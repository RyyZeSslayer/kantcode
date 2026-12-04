"""Local OSM geocoding for the existing systemic_buildings table.
Run from backend: python -m app.geocode_osm --pbf data/kaliningrad.osm.pbf
No external requests, no GigaChat, no schema changes.
"""
import argparse
import csv
import math
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from contextlib import closing
from dataclasses import dataclass
from datetime import date
from pathlib import Path

# Historical (2023) municipal codes, also listed by OKTMO OK 033-2013.
# https://classinform.ru/oktmo/27500000000.html
# https://classinform.ru/oktmo/27700000000.html
DISTRICTS = {
    '27503000': 'багратионовский', '27506000': 'гвардейский',
    '27507000': 'гурьевский', '27510000': 'зеленоградский',
    '27513000': 'краснознаменский', '27514000': 'неманский',
    '27515000': 'нестеровский', '27516000': 'озерский',
    '27518000': 'полесский', '27519000': 'правдинский',
    '27527000': 'славский', '27539000': 'черняховский',
    '27701000': 'калининград', '27705000': 'балтийский',
    '27709000': 'гусевский', '27711000': 'ладушкинский',
    '27712000': 'мамоновский', '27717000': 'пионерский',
    '27725000': 'светловский', '27730000': 'советский',
    '27734000': 'светлогорский', '27740000': 'янтарный',
}
STREET_TYPES = {
    'ул': 'ул', 'улица': 'ул', 'проспект': 'проспект', 'просп': 'проспект',
    'пр-т': 'проспект', 'пр-кт': 'проспект', 'пер': 'пер', 'переулок': 'пер',
    'пл': 'пл', 'площадь': 'пл', 'наб': 'наб', 'набережная': 'наб',
    'б-р': 'бульвар', 'бул': 'бульвар', 'бульвар': 'бульвар',
    'шоссе': 'шоссе', 'проезд': 'проезд', 'тупик': 'тупик', 'аллея': 'аллея',
    'тракт': 'тракт', 'линия': 'линия',
}
PLACE_TYPES = {'city', 'town', 'village', 'hamlet', 'isolated_dwelling'}


def norm(value):
    s = unicodedata.normalize('NFKC', str(value or '')).casefold().replace('ё', 'е')
    s = re.sub(r'[\u2010-\u2015\u2212]', '-', s)
    return re.sub(r'\s+', ' ', s).strip(' ,;.')


def locality(value):
    return re.sub(r'^(?:город|г|поселок|пос|пгт|п|деревня|д|село|с|станция|ст)\.?\s+', '', norm(value))


def street(value):
    parts = norm(value).replace('.', ' ').split()
    if not parts:
        return None
    a, b = STREET_TYPES.get(parts[0]), STREET_TYPES.get(parts[-1])
    if a and b and len(parts) > 1:
        return None
    kind = a or b or ''
    stem = ' '.join(parts[1:] if a else parts[:-1] if b else parts)
    return (kind, stem) if stem else None


def house_number(value):
    s = norm(value).replace('№', '').strip()
    s = re.sub(r'^(?:дом|д)\.?\s*(?=\d)', '', s)
    # Transliterate only visually identical letters in house numbers, not street names.
    s = re.sub(r'(?<=\d)([abcehkmoptxy])(?=\s|/|$)',
               lambda m: m.group(1).translate(str.maketrans('abcehkmoptxy','авсенкмортху')), s)
    s = re.sub(r'(?<![а-яa-z])(?:корпус|корп|к|building)\.?\s*(?=\d)', ' корп ', s)
    s = re.sub(r'(?<![а-яa-z])(?:строение|стр)\.?\s*(?=\d)', ' стр ', s)
    s = re.sub(r'\s*/\s*', '/', s)
    s = re.sub(r'\s+', ' ', s).strip()
    if not re.fullmatch(r'\d+[а-яa-z]?(?:/\d+[а-яa-z]?)?(?: (?:корп|стр) \d+[а-яa-z]?)*', s):
        return None
    return s


def code_parts(value):
    s = norm(value)
    if re.fullmatch(r'27\d{6}(?:\d{3})?', s):
        return s[:8], s if len(s) == 11 and s[-3:] != '000' else None
    return None, None


def district_name(code, value):
    name = norm(value)
    stem = DISTRICTS.get(code)
    if not stem:
        return False
    if code == '27701000':
        return name in {'калининград', 'город калининград', 'г калининград',
                        'городской округ калининград', 'городской округ город калининград',
                        'городской округ «город калининград»'}
    return name in {f'{stem} {s}' for s in ('район', 'муниципальный район', 'городской округ', 'муниципальный округ', 'округ')}


def tag_codes(tags):
    out = set()
    for key, value in tags.items():
        if key.casefold() in {'ref:oktmo', 'oktmo', 'addr:oktmo'}:
            out.update(re.findall(r'(?<!\d)27\d{6}(?:\d{3})?(?!\d)', value))
    return out


@dataclass(frozen=True)
class Target:
    key: str
    municipality: str
    address: str
    district: str
    settlement_code: str | None
    settlement: str
    kind: str
    stem: str
    number: str

    @property
    def index_key(self):
        return self.stem, self.number


def target_from(row):
    m, a = str(row['municipality']), str(row['address'])
    district, settlement_code = code_parts(m)
    if not district:
        # Also support a literal Kaliningrad municipality from a newer import.
        if locality(m) == 'калининград':
            district = '27701000'
        else:
            return None, 'unknown_municipality'
    if district not in DISTRICTS:
        return None, 'unknown_municipality'
    if ', д. ' not in a:
        return None, 'invalid_address'
    road, number = a.rsplit(', д. ', 1)
    parts = [p for p in (norm(x) for x in road.split(',')) if p]
    if not parts:
        return None, 'invalid_address'
    st = street(parts[-1])
    hn = house_number(number)
    if not st or not hn:
        return None, 'invalid_address'
    prefixes = [locality(p) for p in parts[:-1]
                if p not in {'калининградская область', 'калининградская обл', norm(m)}
                and not district_name(district, p)]
    if len(set(prefixes)) > 1:
        return None, 'ambiguous_locality'
    city = prefixes[-1] if prefixes else ''
    if district == '27701000':
        if city and city != 'калининград':
            return None, 'conflicting_locality'
        city = 'калининград'
        if settlement_code == '27701000001':
            settlement_code = None  # Verified sole settlement of this urban district.
    return Target(str(row['building_key']), m, a, district, settlement_code, city, *st, hn), None


@dataclass
class Candidate:
    kind: str
    point: object
    geometry: object
    settlements: set
    codes: set
    districts: set
    ref: str


class Index:
    def __init__(self, targets):
        self.wanted = {t.index_key for t in targets}
        self.districts = {t.district for t in targets}
        self.settlements = {t.settlement for t in targets if t.settlement}
        self.settlement_codes = {t.settlement_code for t in targets if t.settlement_code}
        self.candidates = defaultdict(list)
        self.boundaries = defaultdict(list)
        self.place_boundaries = defaultdict(list)
        self.code_boundaries = defaultdict(list)
        self.stats = Counter()

    def boundary_keys(self, tags):
        names = {norm(tags.get(k)) for k in ('name', 'name:ru', 'official_name', 'official_name:ru')} - {''}
        codes = tag_codes(tags)
        is_admin = tags.get('boundary') == 'administrative'
        level = tags.get('admin_level')
        districts = set()
        if is_admin:
            for c in codes:
                base, settlement = code_parts(c)
                if base in self.districts and settlement is None:
                    districts.add(base)
            if level in {'6', '7', '8'}:
                for d in self.districts:
                    if any(district_name(d, n) for n in names):
                        # Plain Kaliningrad is accepted as its city boundary, not a district elsewhere.
                        if (d == '27701000' or level in {'6', '7'}) and (not codes or any(code_parts(c)[0] == d for c in codes)):
                            districts.add(d)
        places = set()
        if tags.get('place') in PLACE_TYPES or (is_admin and level in {'8','9','10'}):
            places = {locality(n) for n in names} & self.settlements
        exact_codes = (codes & self.settlement_codes) if is_admin or tags.get('place') in PLACE_TYPES else set()
        return districts, places, exact_codes

    def add_boundary(self, keys, geom):
        districts, places, codes = keys
        for key in districts:
            self.boundaries[key].append(geom)
        for key in places:
            self.place_boundaries[key].append(geom)
        for key in codes:
            self.code_boundaries[key].append(geom)

    def address_key(self, tags):
        st = street(tags.get('addr:street'))
        hn = house_number(tags.get('addr:housenumber'))
        if not st or not hn or (st[1], hn) not in self.wanted:
            return None
        if tags.get('addr:interpolation') or tags.get('building') in {'demolished', 'destroyed', 'construction'}:
            return None
        return st, hn

    def add_address(self, tags, point, geometry, ref, parsed=None):
        parsed = parsed or self.address_key(tags)
        if parsed is None or not (54.2 <= point.y <= 55.4 and 19.5 <= point.x <= 23.0):
            return
        st, hn = parsed
        settlements = {locality(tags.get(k)) for k in ('addr:city','addr:town','addr:village','addr:hamlet','addr:place')} - {''}
        ds = {norm(tags.get(k)) for k in ('addr:district','addr:county','addr:municipality')} - {''}
        self.candidates[(st[1],hn)].append(Candidate(st[0],point,geometry,settlements,tag_codes(tags),ds,ref))
        self.stats['address_objects'] += 1

    def load(self, pbf):
        import osmium
        from shapely import wkb
        from shapely.geometry import Point
        from shapely.validation import make_valid
        factory = osmium.geom.WKBFactory()
        index = self

        class Reader(osmium.SimpleHandler):
            def node(self, n):
                if not n.tags.get('addr:street') or not n.tags.get('addr:housenumber'):
                    return
                tags = dict(n.tags)
                parsed = index.address_key(tags)
                if parsed and n.location.valid():
                    index.add_address(tags, Point(n.location.lon,n.location.lat), None, f'n{n.id}', parsed)

            def area(self, a):
                if not (a.tags.get('boundary') == 'administrative' or a.tags.get('place') in PLACE_TYPES
                        or (a.tags.get('addr:street') and a.tags.get('addr:housenumber'))):
                    return
                tags = dict(a.tags)
                keys = index.boundary_keys(tags)
                parsed = index.address_key(tags)
                if not any(keys) and parsed is None:
                    return
                try:
                    poly = wkb.loads(factory.create_multipolygon(a), hex=True)
                    if not poly.is_valid:
                        poly = make_valid(poly)
                    if poly.is_empty or poly.geom_type not in {'Polygon','MultiPolygon'}:
                        index.stats['invalid_geometry'] += 1
                        return
                except Exception:
                    # Do not stop a regional scan for one malformed OSM geometry.
                    index.stats['invalid_geometry'] += 1
                    return
                if any(keys):
                    index.add_boundary(keys, poly)
                if parsed is not None and tags.get('boundary') != 'administrative':
                    index.add_address(tags, poly.representative_point(), poly,
                                      ('w' if a.from_way() else 'r') + str(a.orig_id()), parsed)

        Reader().apply_file(str(pbf), locations=True)

    @staticmethod
    def inside(polygons, point):
        return any(g.covers(point) for g in polygons)

    def eligible(self, target, c):
        if target.kind and c.kind and target.kind != c.kind:
            return False, 'street_type_mismatch'
        explicit_districts = {code_parts(code)[0] for code in c.codes} - {None}
        if explicit_districts and target.district not in explicit_districts:
            return False, 'municipality_mismatch'
        polygons = self.boundaries.get(target.district, [])
        if polygons:
            if not self.inside(polygons, c.point):
                return False, 'municipality_mismatch'
        elif target.district not in explicit_districts and not any(district_name(target.district, n) for n in c.districts):
            # City is the sole settlement of its urban district. Don't infer other districts from their centres.
            if target.district == '27701000' and c.settlements and 'калининград' not in c.settlements:
                return False, 'municipality_mismatch'
            if target.district != '27701000' or 'калининград' not in c.settlements:
                return False, 'municipality_unverified'
        if target.settlement_code:
            if target.settlement_code not in c.codes and not self.inside(self.code_boundaries.get(target.settlement_code, []), c.point):
                return False, 'settlement_code_unverified'
        if target.settlement:
            if target.settlement not in c.settlements:
                if c.settlements:
                    return False, 'settlement_mismatch'
                # Kaliningrad city boundary is enough even if addr:city is omitted.
                if not (target.district == '27701000' and polygons) and not self.inside(self.place_boundaries.get(target.settlement, []), c.point):
                    return False, 'settlement_unverified'
        return True, None

    def match(self, target, strict_locality=False):
        if strict_locality and not (target.settlement or target.settlement_code):
            return None, 'settlement_required', 0
        pool = self.candidates.get(target.index_key, [])
        if not pool:
            return None, 'not_in_osm', 0
        eligible, reasons = [], Counter()
        for c in pool:
            ok, reason = self.eligible(target, c)
            if ok:
                eligible.append(c)
            else:
                reasons[reason] += 1
        if not eligible:
            return None, reasons.most_common(1)[0][0], 0
        # A polygon plus an address/entrance node inside it is a single building.
        # Distinct building polygons never collapse based only on distance.
        groups = []
        for c in sorted(eligible,key=lambda c: (c.geometry is None,c.ref)):
            matches = [g for g in groups if same_object(g[0],c)]
            if len(matches) == 1:
                matches[0].append(c)
            else:
                groups.append([c])
        if len(groups) != 1:
            return None, 'multiple_osm_matches', len(groups)
        # If other potentially relevant address objects lack settlement evidence,
        # avoid declaring the candidate unique in that settlement.
        if reasons['settlement_unverified'] or reasons['settlement_code_unverified'] or reasons['municipality_unverified']:
            return None, 'additional_unverified_matches', len(groups)
        chosen = groups[0][0]
        source = 'osm_exact' if target.settlement or target.settlement_code else 'osm_unique_district'
        return chosen, source, 1


def same_object(a,b):
    if a.geometry is not None and b.geometry is not None:
        return a.geometry.equals(b.geometry)
    if a.geometry is not None:
        return a.geometry.covers(b.point)
    if b.geometry is not None:
        return b.geometry.covers(a.point)
    # Collapse duplicate address nodes only if nearly identical (<= 3 metres).
    dx = (a.point.x-b.point.x)*111320*math.cos(math.radians((a.point.y+b.point.y)/2))
    dy = (a.point.y-b.point.y)*111320
    return math.hypot(dx,dy) <= 3


def load_houses(all_houses, as_of):
    from app import ai
    if all_houses:
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            cur.execute('''SELECT b.building_key,b.municipality,b.address,b.latitude,b.longitude
                FROM systemic_buildings b WHERE EXISTS (SELECT 1 FROM systemic_appeals a WHERE a.building_key=b.building_key)
                ORDER BY b.building_key''')
            return cur.fetchall(), 'all dates'
    from app.systemic_api import load_overview
    data = load_overview(as_of)
    return data['houses'], data['as_of']


def save_points(records):
    from app import ai
    with closing(ai.connect()) as conn, closing(conn.cursor()) as cur:
        conn.start_transaction()
        try:
            saved = 0
            for target, c, source in records:
                cur.execute('''UPDATE systemic_buildings SET latitude=%s,longitude=%s,coordinate_source=%s
                    WHERE building_key=%s AND municipality=%s AND address=%s
                    AND (latitude IS NULL OR longitude IS NULL)''',
                    (round(c.point.y,7),round(c.point.x,7),source,target.key,target.municipality,target.address))
                saved += cur.rowcount
            conn.commit()
            return saved
        except BaseException:
            conn.rollback()
            raise


def run(args):
    pbf = Path(args.pbf)
    if not pbf.is_file() or pbf.stat().st_size == 0:
        raise ValueError(f'OSM file not found or empty: {pbf}')
    houses, scope = load_houses(args.all, args.as_of)
    pending = [h for h in houses if h['latitude'] is None or h['longitude'] is None]
    print(f'Scope: {scope}; houses: {len(houses)}; already mapped: {len(houses)-len(pending)}; missing: {len(pending)}', flush=True)
    targets, report, counts = [], [], Counter()
    for h in pending:
        t, reason = target_from(h)
        if t:
            targets.append(t)
        else:
            counts[reason] += 1
            report.append((h['building_key'],h['municipality'],h['address'],reason,0,'','',''))
    print(f'Addresses suitable for OSM lookup: {len(targets)}', flush=True)
    records = []
    if targets:
        index = Index(targets)
        print(f'Reading {pbf} locally (no external API)...', flush=True)
        index.load(pbf)
        print(f'OSM address objects: {index.stats["address_objects"]}; matched municipality boundaries: {len(index.boundaries)}/{len(index.districts)}; invalid geometries: {index.stats["invalid_geometry"]}', flush=True)
        if index.districts - index.boundaries.keys():
            print('No municipality polygon for: '+', '.join(sorted(index.districts-index.boundaries.keys())),flush=True)
        for t in targets:
            c, reason, n = index.match(t,args.strict_locality)
            counts[reason] += 1
            if c:
                records.append((t,c,reason))
            report.append((t.key,t.municipality,t.address,reason,n,round(c.point.y,7) if c else '',round(c.point.x,7) if c else '',c.ref if c else ''))
    if args.report:
        path = Path(args.report)
        path.parent.mkdir(parents=True,exist_ok=True)
        # Addresses are local only. Do not commit the report to a public repository.
        with path.open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f)
            w.writerow(['building_key','municipality','address','result','matches','latitude','longitude','osm_object'])
            w.writerows(report)
        print(f'Local report: {path}',flush=True)
    for reason,n in sorted(counts.items()):
        print(f'{reason}: {n}',flush=True)
    print(f'Matched: {len(records)}/{len(pending)}',flush=True)
    if args.dry_run:
        print('Dry run: no MySQL writes.',flush=True)
    elif records:
        saved=save_points(records)
        print(f'Saved coordinates: {saved}; refresh Statistics in browser.',flush=True)
    else:
        print('No new coordinates saved. See reasons in report.',flush=True)
    return 0


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pbf', default='data/kaliningrad.osm.pbf',help='Path to local OSM PBF file')
    p.add_argument('--as-of',type=date.fromisoformat,help='Reporting date; default is latest appeal date')
    p.add_argument('--all',action='store_true',help='All buildings across the whole database')
    p.add_argument('--strict-locality',action='store_true',help='Do not match district-only addresses')
    p.add_argument('--dry-run',action='store_true',help='Read and report; do not write MySQL')
    p.add_argument('--report',default='data/osm_geocode_report.csv',help='Local CSV report path')
    args=p.parse_args()
    if args.all and args.as_of:
        p.error('--all and --as-of cannot be combined')
    try:
        return run(args)
    except ImportError as exc:
        print(f'Missing dependency: {exc}; install osmium and shapely into backend .venv',file=sys.stderr)
    except ValueError as exc:
        print(f'OSM geocoding: {exc}',file=sys.stderr)
    except Exception as exc:
        print(f'OSM geocoding failed: {type(exc).__name__} (errno={getattr(exc,"errno",None)}); check PBF, MySQL and grants.',file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
