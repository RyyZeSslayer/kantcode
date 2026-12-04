"""Local OSM geocoding for the existing systemic_buildings table.
Run from backend: python -m app.geocode_osm --pbf data/kaliningrad.osm.pbf
No external requests, no GigaChat, no schema changes.
Low-memory path: three streaming scans and sparse reference sets.
Version: osm-geocode-v3.0
"""
import argparse
import csv
import math
import re
import sys
import time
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


def stream_osm(pbf, mode, callback, tagged=False):
    """Push-based reader; cap libosmium queues before importing the library.

    No BackReferenceWriter, IdTracker, native dense ID filter or area cache.
    Membership checks are performed in Python sparse sets.
    """
    import os
    os.environ.update({
        'OSMIUM_POOL_THREADS': '1',
        'OSMIUM_USE_POOL_THREADS_FOR_PBF_PARSING': 'false',
        'OSMIUM_MAX_INPUT_QUEUE_SIZE': '2',
        'OSMIUM_MAX_OSMDATA_QUEUE_SIZE': '2',
        'OSMIUM_MAX_WORK_QUEUE_SIZE': '2',
        'OSMIUM_MAX_OUTPUT_QUEUE_SIZE': '2',
    })
    import osmium

    class Reader(osmium.SimpleHandler):
        def node(self, obj):
            if mode != 'way':
                callback(obj, 'n')

        def way(self, obj):
            if mode != 'node':
                callback(obj, 'w')

        def relation(self, obj):
            if mode == 'all':
                callback(obj, 'r')

    entities = {'all': osmium.osm.NODE | osmium.osm.WAY | osmium.osm.RELATION,
                'way': osmium.osm.WAY, 'node': osmium.osm.NODE}[mode]
    filters = [osmium.filter.KeyFilter('addr:housenumber', 'boundary', 'place')] if tagged else []
    with osmium.io.Reader(str(pbf), entities) as reader:
        osmium.apply(reader, *filters, Reader())


def relation_polygon(outer_lines, inner_lines):
    """Assemble complete outer/inner rings without guessing missing segments.

    GEOS merges boundary fragments by endpoints. Holes are assigned to the
    smallest containing outer ring. Incomplete or invalid geometries are skipped.
    """
    from shapely.geometry import LineString, MultiLineString, Polygon, MultiPolygon
    from shapely.ops import linemerge
    from shapely.errors import GEOSException

    def rings(lines):
        if not lines:
            return []
        # Keep already closed rings separate; merge only open fragments.
        complete, open_lines = [], []
        for points in lines:
            line = LineString(points)
            (complete if line.is_closed else open_lines).append(line)
        if open_lines:
            merged = linemerge(MultiLineString(open_lines))
            complete.extend([merged] if merged.geom_type == 'LineString' else list(merged.geoms))
        if not all(line.is_ring for line in complete):
            return None
        result = [Polygon(line) for line in complete]
        if any(p.is_empty or not p.is_valid or p.area <= 0 for p in result):
            return None
        return result

    try:
        outers, inners = rings(outer_lines), rings(inner_lines)
        if not outers or inners is None:
            return None
        holes = [[] for _ in outers]
        for inner in inners:
            containers = [i for i, outer in enumerate(outers) if outer.contains(inner) and outer.area > inner.area]
            if not containers:
                return None
            i = min(containers, key=lambda j: outers[j].area)
            holes[i].append(inner.exterior.coords)
        polygons = [Polygon(outer.exterior.coords, holes[i]) for i, outer in enumerate(outers)]
        result = polygons[0] if len(polygons) == 1 else MultiPolygon(polygons)
        return result if result.is_valid and not result.is_empty else None
    except (GEOSException, ValueError, TypeError):
        return None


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
        self.unresolved = set()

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
        if not tags.get('addr:street') or not tags.get('addr:housenumber'):
            return None
        st = street(tags['addr:street'])
        hn = house_number(tags['addr:housenumber'])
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

    def select_object(self, tags, kind):
        """Keep exact address candidates and relevant boundary definitions only.

        Untagged member ways/nodes are collected in later streaming scans.
        Never discard same-street candidates merely because the city is missing:
        the existing match() logic must be able to detect ambiguity.
        """
        if self.address_key(tags) is not None:
            return True
        if kind == 'n':
            return False
        if tags.get('boundary') != 'administrative' and tags.get('place') not in PLACE_TYPES:
            return False
        return any(self.boundary_keys(tags))

    def load(self, pbf):
        """Three streaming passes, no native reference or whole-region location index."""
        from shapely.geometry import Point, Polygon
        from shapely.errors import GEOSException
        started = time.monotonic()
        selected_ways, selected_relations = {}, {}
        way_refs = set()
        needed_nodes = set()
        coords = {}
        # Fail cleanly rather than allowing unexpectedly large extracts to exhaust RAM.
        max_ways, max_refs, max_selected = 50000, 300000, 20000
        ref_count = relation_ref_count = 0
        seen = kept = 0
        last_progress = started

        def progress(label):
            nonlocal last_progress
            now = time.monotonic()
            if now - last_progress >= 5:
                print(f'  {label}; elapsed: {now-started:.1f}s', flush=True)
                last_progress = now

        def store_way(obj, tags):
            nonlocal ref_count
            refs = tuple(int(n.ref) for n in obj.nodes)
            if obj.id in selected_ways:
                return
            ref_count += len(refs)
            if len(selected_ways) >= max_ways or ref_count > max_refs:
                raise ValueError('Low-memory geometry limit exceeded; use a narrower --as-of period/extract')
            selected_ways[int(obj.id)] = (tags, refs)
            needed_nodes.update(refs)

        def mark_invalid(tags):
            self.stats['invalid_geometry'] += 1
            parsed = self.address_key(tags)
            if parsed:
                self.unresolved.add((parsed[0][1], parsed[1]))

        def select(obj, kind):
            nonlocal seen, kept, relation_ref_count
            seen += 1
            tags = dict(obj.tags)
            if self.select_object(tags, kind):
                kept += 1
                if kept > max_selected:
                    raise ValueError('Low-memory selected object limit exceeded; use a narrower --as-of period/extract')
                if kind == 'n':
                    if obj.location.valid():
                        self.add_address(tags, Point(obj.location.lon, obj.location.lat), None, f'n{obj.id}')
                    else:
                        mark_invalid(tags)
                elif kind == 'w':
                    store_way(obj, tags)
                else:
                    members = []
                    unsupported = False
                    for m in obj.members:
                        role = m.role or 'outer'
                        if role in {'outer', 'inner'}:
                            if m.type != 'w':
                                # Nested geometry is not silently replaced by an incomplete polygon.
                                unsupported = True
                            else:
                                members.append((int(m.ref), role))
                                way_refs.add(int(m.ref))
                                relation_ref_count += 1
                                if relation_ref_count > max_refs:
                                    raise ValueError('Low-memory relation reference limit exceeded')
                        elif m.type == 'w' and role not in {'admin_centre', 'label', 'subarea'}:
                            unsupported = True
                        if len(way_refs) > max_ways or len(members) > max_ways:
                            raise ValueError('Low-memory relation member limit exceeded')
                    selected_relations[int(obj.id)] = (tags, members, unsupported)
            if seen % 512 == 0:
                progress(f'scanned tagged objects: {seen:,}; selected: {kept:,}')

        print('Stage 1/3: selecting relevant addresses and boundaries...', flush=True)
        stream_osm(pbf, 'all', select, tagged=True)
        print(f'Stage 1/3 done: {seen:,} tagged objects, {kept:,} selected.', flush=True)

        # All geometry references are stored in sparse Python sets, proportional
        # to selected objects, not the largest OSM identifier.
        remaining_ways = way_refs - selected_ways.keys()
        total_ways = len(remaining_ways)
        scanned_ways = 0
        print(f'Stage 2/3: collecting {total_ways:,} referenced ways...', flush=True)
        def collect_way(obj, kind):
            nonlocal scanned_ways
            scanned_ways += 1
            if obj.id in remaining_ways:
                store_way(obj, {})
                remaining_ways.remove(obj.id)
            if scanned_ways % 4096 == 0:
                progress(f'ways scanned: {scanned_ways:,}; found: {total_ways-len(remaining_ways):,}/{total_ways:,}')
        if remaining_ways:
            stream_osm(pbf, 'way', collect_way)
        print(f'Stage 2/3 done: {len(selected_ways):,} stored ways; {len(remaining_ways):,} missing; {len(needed_nodes):,} required nodes.', flush=True)

        total_nodes = len(needed_nodes)
        scanned_nodes = 0
        print(f'Stage 3/3: collecting {total_nodes:,} referenced node coordinates...', flush=True)
        def collect_node(obj, kind):
            nonlocal scanned_nodes
            scanned_nodes += 1
            if obj.id in needed_nodes and obj.location.valid():
                coords[int(obj.id)] = (obj.location.lon, obj.location.lat)
                needed_nodes.remove(obj.id)
            if scanned_nodes % 16384 == 0:
                progress(f'nodes scanned: {scanned_nodes:,}; found: {len(coords):,}/{total_nodes:,}')
        if needed_nodes:
            stream_osm(pbf, 'node', collect_node)
        print(f'  coordinates collected: {len(coords):,}/{total_nodes:,}; building geometry...', flush=True)

        def way_line(way_id):
            item = selected_ways.get(way_id)
            if item is None:
                return None
            refs = item[1]
            if len(refs) < 2 or any(n not in coords for n in refs):
                return None
            return [coords[n] for n in refs]

        def publish(tags, poly, ref):
            if poly is None or poly.is_empty or not poly.is_valid or poly.geom_type not in {'Polygon','MultiPolygon'}:
                mark_invalid(tags)
                return
            keys = self.boundary_keys(tags)
            if any(keys):
                self.add_boundary(keys, poly)
            if self.address_key(tags) is not None and tags.get('boundary') != 'administrative':
                self.add_address(tags, poly.representative_point(), poly, ref)

        for wid, (tags, refs) in selected_ways.items():
            if not tags:
                continue
            line = way_line(wid)
            try:
                poly = Polygon(line) if line and len(line) >= 4 and refs[0] == refs[-1] else None
            except (GEOSException, ValueError, TypeError):
                poly = None
            publish(tags, poly, f'w{wid}')
        for rid, (tags, members, unsupported) in selected_relations.items():
            outer, inner = [], []
            if not unsupported:
                for wid, role in members:
                    line = way_line(wid)
                    if line is None:
                        unsupported = True
                        break
                    (outer if role == 'outer' else inner).append(line)
            poly = None if unsupported else relation_polygon(outer, inner)
            publish(tags, poly, f'r{rid}')
        print(f'Stage 3/3 done: total elapsed {time.monotonic()-started:.1f}s', flush=True)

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
        if target.index_key in self.unresolved:
            return None, 'incomplete_osm_geometry', 0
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
    print('Local OSM geocoder: osm-geocode-v3.0 (low RAM)', flush=True)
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
    except KeyboardInterrupt:
        print('OSM geocoding interrupted by user.', file=sys.stderr)
        return 130
    except ImportError as exc:
        print(f'Missing dependency: {exc}; install osmium and shapely into backend .venv',file=sys.stderr)
    except ValueError as exc:
        print(f'OSM geocoding: {exc}',file=sys.stderr)
    except Exception as exc:
        print(f'OSM geocoding failed: {type(exc).__name__} (errno={getattr(exc,"errno",None)}); check PBF, MySQL and grants.',file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
