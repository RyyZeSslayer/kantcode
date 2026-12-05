#!/usr/bin/env python3
"""Generate a building-coordinate catalog from the actual /api/appeals pages and local OSM.
Run locally in backend, not on the low-memory server.
No database access, no calls to GigaChat, Nominatim or Yandex.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import os
import tempfile

import requests
from building_address import normalize_building
from osm_index import Index, target_from

DEFAULT_API = 'http://94.232.42.161:8000/api'
BACKEND_DIR = Path(__file__).resolve().parent
MAX_PAGES = 20_000


def optional_int(value):
    if value is None or value == '':
        return None
    n = int(value)
    if n < 0:
        raise ValueError('Invalid API pagination header')
    return n


def collect_addresses(session, api, progress=True):
    """Keep only normalized building pairs, not appeal texts or apartment addresses."""
    addresses, ids = set(), set()
    missing = 0
    expected = expected_pages = None
    for page in range(1, MAX_PAGES+1):
        r = session.get(api.rstrip('/')+'/appeals', params={'page':page,'page_size':50}, timeout=(10,60))
        r.raise_for_status()
        rows = r.json()
        if not isinstance(rows,list):
            raise ValueError('Expected JSON array from /api/appeals')
        total = optional_int(r.headers.get('X-Total-Count'))
        pages = optional_int(r.headers.get('X-Total-Pages'))
        actual_page = optional_int(r.headers.get('X-Page'))
        if actual_page is not None and actual_page != page:
            raise ValueError('API returned wrong page')
        if page == 1:
            expected, expected_pages = total, pages
        elif ((expected is not None and total is not None and expected != total) or
              (expected_pages is not None and pages is not None and expected_pages != pages)):
            raise ValueError('Appeals changed during pagination; retry')
        for row in rows:
            if not isinstance(row,dict) or row.get('id') is None or str(row.get('id')) == '':
                raise ValueError('Appeal without ID')
            identity = str(row['id'])
            if identity in ids:
                raise ValueError('Duplicate appeal ID across pages; retry when ranking is not being refreshed')
            ids.add(identity)
            pair = normalize_building(row.get('address'), row.get('municipality'))
            if pair:
                addresses.add(pair)
            else:
                missing += 1
        if progress and (page == 1 or page % 10 == 0):
            print(f'API: page {page}/{expected_pages if expected_pages is not None else "?"}; appeals {len(ids)}/{expected if expected is not None else "?"}; distinct building addresses {len(addresses)}', flush=True)
        if expected is not None and len(ids)>expected:
            raise ValueError('API returned more appeals than total count')
        if ((expected is not None and len(ids)==expected) or
                (expected_pages is not None and page>=expected_pages) or not rows):
            if expected is not None and len(ids)!=expected:
                raise ValueError('Incomplete API pagination; retry')
            return sorted(addresses), len(ids), missing
    raise ValueError('Too many pages; no incomplete catalog published')


def match_addresses(addresses, pbf, batch_size, index_cls=Index):
    counts = Counter()
    targets=[]
    entries=[]
    for municipality, address in addresses:
        # Same canonical address key as in src/appealsMapData.mjs.
        t,reason=target_from({'building_key':json.dumps([municipality,address],ensure_ascii=False), 'municipality':municipality,'address':address})
        if t:
            targets.append(t)
        else:
            counts[reason]+=1
    print(f'Addresses suitable for local OSM lookup: {len(targets)} / {len(addresses)}',flush=True)
    for offset in range(0,len(targets),batch_size):
        chunk=targets[offset:offset+batch_size]
        print(f'OSM batch {offset//batch_size+1}/{(len(targets)+batch_size-1)//batch_size}: {len(chunk)} addresses',flush=True)
        index=index_cls(chunk)
        index.load(pbf)
        for t in chunk:
            candidate,source,_=index.match(t)
            counts[source]+=1
            if candidate is not None:
                entries.append({'municipality':t.municipality,'address':t.address,
                    'pos':[round(float(candidate.point.y),7),round(float(candidate.point.x),7)],
                    'source':source,'ref':candidate.ref})
        del index
    return entries,counts


def write_catalog(path,catalog):
    path.parent.mkdir(parents=True,exist_ok=True)
    # Never leave half-written data if the process is interrupted.
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=path.parent,delete=False) as f:
            tmp=Path(f.name)
            json.dump(catalog,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        os.replace(tmp,path)
    finally:
        if tmp is not None and tmp.exists():
            tmp.unlink()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--api',default=DEFAULT_API,help='Backend API prefix, including /api')
    parser.add_argument('--pbf',default=str(BACKEND_DIR / 'data' / 'kaliningrad.osm.pbf'),help='Path to already downloaded local PBF')
    parser.add_argument('--output',default=str(BACKEND_DIR.parent / 'public' / 'appeal-house-coordinates.json'))
    parser.add_argument('--batch-size',type=int,default=1500,help='Max address groups per PBF scan; reduce on memory errors')
    args=parser.parse_args()
    try:
        if not 1<=args.batch_size<=5000:
            raise ValueError('--batch-size must be between 1 and 5000')
        pbf=Path(args.pbf)
        if not pbf.is_file() or pbf.stat().st_size==0:
            raise ValueError(f'PBF file missing or empty: {pbf}')
        import osmium  # fail early if missing; no PBF processing is done on server
        import shapely
        print('Reading all appeals from API. No MySQL or GigaChat access.',flush=True)
        with requests.Session() as session:
            addresses,total,missing=collect_addresses(session,args.api)
        print(f'Loaded {total} appeals; {len(addresses)} distinct building addresses; {missing} appeals without a reliable building address.',flush=True)
        if total and not addresses:
            raise ValueError('API provides no usable municipality/address pairs. Check APPEALS_PUBLIC_TEXT_REVIEWED and APPEALS_PUBLIC_ADDRESS_REVIEWED for reviewed data.')
        entries,counts=match_addresses(addresses,pbf,args.batch_size)
        result={'version':1,'generated_at':datetime.now(timezone.utc).isoformat(),'source':'OpenStreetMap local PBF',
                'address_count':len(addresses),'entries':entries,'diagnostics':dict(counts)}
        write_catalog(Path(args.output),result)
        print(f'Written {args.output}: {len(entries)} mapped address groups out of {len(addresses)}; confirmed {counts["osm_exact"]}; district-only {counts["osm_unique_district"]}.',flush=True)
        print('Diagnostics:',', '.join(f'{k}={v}' for k,v in sorted(counts.items())),flush=True)
        if not entries:
            print('No exact or unique district matches. Map will not invent points. Check addresses/PBF coverage.',flush=True)
        return 0
    except KeyboardInterrupt:
        print('Interrupted; existing coordinate catalog retained.',file=sys.stderr)
        return 130
    except ImportError as e:
        print(f'Missing dependency: {e}; install requests osmium shapely.',file=sys.stderr)
    except (ValueError,OSError,requests.RequestException,RuntimeError) as e:
        print(f'Coordinate catalog failed: {e}',file=sys.stderr)
    return 1

if __name__=='__main__':
    sys.exit(main())
