"""Read-only analytics endpoints backed by the last published MySQL classification."""
from contextlib import closing
from datetime import date, datetime, timezone
import hmac
import ipaddress
import logging
import os
import re

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from app import ai, systemic

router = APIRouter(prefix='/systemic', tags=['systemic problems'])
log = logging.getLogger(__name__)
HEADERS = {'Cache-Control': 'no-store', 'X-Systemic-Version': systemic.VERSION}


def loopback(host):
    if host == 'localhost':
        return True
    try:
        return ipaddress.ip_address(host or '').is_loopback
    except ValueError:
        return False


def require_access(request):
    expected = os.getenv('SYSTEMIC_READ_TOKEN', '').strip()
    if expected:
        if len(expected) < 32:
            raise HTTPException(503, 'SYSTEMIC_READ_TOKEN must have at least 32 characters')
        local = bool(request.client and loopback(request.client.host) and loopback(request.url.hostname))
        if request.url.scheme != 'https' and not local:
            raise HTTPException(403, 'Systemic read token requires HTTPS or localhost')
        scheme, _, supplied = request.headers.get('authorization', '').partition(' ')
        if scheme.lower() != 'bearer' or not hmac.compare_digest(supplied.encode(), expected.encode()):
            raise HTTPException(401, 'Systemic analytics token required', headers={'WWW-Authenticate': 'Bearer', **HEADERS})
    elif not ai.enabled('SYSTEMIC_PUBLIC_READ'):
        raise HTTPException(403, 'Systemic analytics read access is not configured')
    if not ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED'):
        raise HTTPException(403, 'Building addresses have not been approved for display')


def fail(exc):
    log.warning('Systemic database error: %s (errno=%s)', type(exc).__name__, getattr(exc, 'errno', None))
    return HTTPException(503, 'Systemic data unavailable. Apply systemic.sql, check database grants and run app.systemic.', headers=HEADERS)


def snapshot(cur, selected):
    today = datetime.now(systemic.LOCAL_TZ).date()
    if selected and not date(1900, 1, 1) <= selected <= today:
        raise HTTPException(422, 'Invalid reporting date', headers=HEADERS)
    cur.execute('SELECT refreshed_at,classifier,source_count FROM systemic_snapshot WHERE id=1')
    meta = cur.fetchone()
    if meta is None:
        raise HTTPException(409, 'No published classification. Run python -m app.systemic first.', headers=HEADERS)
    cur.execute('''SELECT MIN(CASE WHEN appeal_day <= %s THEN appeal_day END) AS coverage_start,
        MAX(CASE WHEN appeal_day <= %s THEN appeal_day END) AS latest_appeal_date,
        COALESCE(SUM(appeal_day IS NULL),0) AS missing_date_count,
        COALESCE(SUM(appeal_day > %s),0) AS future_date_count
        FROM systemic_appeals''', (today, today, today))
    coverage = cur.fetchone()
    latest = coverage['latest_appeal_date']
    # Historical hackathon datasets open on the latest real date; UI has a "today" button.
    as_of = selected or latest or today
    if as_of < date(1900, 1, 1):
        as_of = today
    meta['refreshed_at'] = meta['refreshed_at'].replace(tzinfo=timezone.utc)
    meta.update(coverage, today=today, default_as_of=latest if latest and latest >= date(1900, 1, 1) else today)
    return as_of, meta


# Include previous 28 days, last 7 days, and genuinely open earlier requests.
# No text or score needed for the analytics query.
ROW_SQL = '''SELECT a.appeal_id,a.building_key,a.appeal_day,a.problem_codes,
    b.municipality,b.address,COALESCE(b.management_company,b.agency_company) AS company,
    b.latitude,b.longitude,w.forwarded_at,w.due_at,w.response_at,w.closed_at
    FROM systemic_appeals a LEFT JOIN systemic_buildings b ON b.building_key=a.building_key
    LEFT JOIN systemic_workflow w ON w.appeal_id=a.appeal_id
    WHERE a.appeal_day <= %s AND (a.appeal_day >= %s OR
      (w.forwarded_at <= %s AND (w.closed_at IS NULL OR w.closed_at > %s)))'''


def load_overview(selected):
    with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
        conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
        try:
            as_of, meta = snapshot(cur, selected)
            _, start = systemic.period(as_of)
            clock = systemic.reporting_clock(as_of)
            cur.execute(ROW_SQL, (as_of, start, clock, clock))
            data = systemic.analyze(cur, as_of, meta['coverage_start'], clock)
            data['snapshot'] = meta
            data['thresholds'] = {'recent_days': systemic.RECENT_DAYS, 'baseline_days': systemic.BASELINE_DAYS,
                                  'early_count': systemic.EARLY_COUNT, 'systemic_count': systemic.SYSTEMIC_COUNT,
                                  'growth_factor': systemic.GROWTH_FACTOR}
            return data
        finally:
            conn.rollback()


@router.get('/overview')
def overview(request: Request, as_of: date | None = Query(None)):
    require_access(request)
    try:
        return JSONResponse(jsonable_encoder(load_overview(as_of)), headers=HEADERS)
    except HTTPException:
        raise
    except Exception as exc:
        raise fail(exc) from None


@router.get('/houses/{building_key}/appeals')
def house_appeals(request: Request, building_key: str, as_of: date | None = Query(None),
                  page: int = Query(1, ge=1, le=100000), page_size: int = Query(25, ge=1, le=50)):
    require_access(request)
    if not re.fullmatch(r'[0-9a-f]{64}', building_key):
        raise HTTPException(404, 'Building not found', headers=HEADERS)
    try:
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
            try:
                as_of, _ = snapshot(cur, as_of)
                cur.execute('SELECT building_key,municipality,address FROM systemic_buildings WHERE building_key=%s', (building_key,))
                building = cur.fetchone()
                if building is None:
                    raise HTTPException(404, 'Building not found', headers=HEADERS)
                recent_start, baseline_start = systemic.period(as_of)
                clock = systemic.reporting_clock(as_of)
                # Current text is opt-in. The date/category evidence comes from the saved snapshot.
                text = ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED')
                extra = ', LEFT(s.subject,160) AS subject, LEFT(s.description,700) AS description' if text else ', NULL AS subject, NULL AS description'
                sql_from = ''' FROM systemic_appeals a LEFT JOIN systemic_workflow w ON w.appeal_id=a.appeal_id
                    JOIN stats s ON s.id=a.appeal_id WHERE a.building_key=%s AND a.appeal_day<=%s AND
                    (a.appeal_day >= %s OR (w.forwarded_at <= %s AND (w.closed_at IS NULL OR w.closed_at > %s)))'''
                params = (building_key, as_of, baseline_start, clock, clock)
                cur.execute('SELECT COUNT(*) AS n' + sql_from, params)
                total = cur.fetchone()['n']
                cur.execute('''SELECT a.appeal_id,a.appeal_day,a.problem_codes,w.forwarded_at,w.due_at,w.response_at,w.closed_at'''
                            + extra + sql_from + ' ORDER BY a.appeal_day DESC,a.appeal_id DESC LIMIT %s OFFSET %s',
                            params + (page_size, (page-1)*page_size))
                rows = []
                for row in cur.fetchall():
                    state = systemic.workflow_state(row, clock)
                    codes = systemic.decode_codes(row['problem_codes'])
                    rows.append({'appeal_id': row['appeal_id'], 'appeal_day': row['appeal_day'],
                                 'categories': [systemic.TAXONOMY[c] for c in codes], 'status': state,
                                 'period': 'recent' if row['appeal_day'] >= recent_start else 'previous' if row['appeal_day'] >= baseline_start else 'older',
                                 'subject': row['subject'], 'description': row['description']})
                data = {'building': building, 'as_of': as_of, 'page': page, 'page_size': page_size,
                        'total_count': total, 'appeals': rows, 'text_enabled': text}
            finally:
                conn.rollback()
        return JSONResponse(jsonable_encoder(data), headers=HEADERS)
    except HTTPException:
        raise
    except Exception as exc:
        raise fail(exc) from None
