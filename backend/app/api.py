"""Paginated MySQL appeals and an authenticated, nonblocking AI refresh."""
from contextlib import closing
from datetime import datetime, timezone
import hmac
import ipaddress
import logging
import os
import subprocess
import sys
import threading

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app import ai

router = APIRouter()
log = logging.getLogger(__name__)
VERSION = 'appeals-mysql-v5.2'
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 50
MAX_RESPONSE_BYTES = 1024 * 1024
PAGE_HEADERS = ['X-Backend-Version', 'X-Page', 'X-Page-Size',
                'X-Total-Count', 'X-Total-Pages', 'X-Ranked-Count']
HEADERS = {'X-Backend-Version': VERSION, 'Cache-Control': 'no-store'}


def projection(show_text, show_address):
    fields = {
        'subject': 'LEFT(s.subject, 160)',
        'subsubject': 'LEFT(s.subsubject, 160)',
        'municipality': 's.municipality',
        'description': 'LEFT(s.description, 1200)',
        'answer': 'LEFT(s.answer, 700)',
        'appeal_date': 's.appeal_date',
        'agency': 'LEFT(s.agency, 160)',
        'created_at': 's.created_at',
    }
    columns = [f'{expr if show_text else "NULL"} AS {name}'
               for name, expr in fields.items()]
    columns.append(('LEFT(s.address, 512)' if show_address else 'NULL') + ' AS address')
    return 's.id, ' + ', '.join(columns) + ', r.priority_score, r.ranked_at'


def counts(cur):
    cur.execute('SELECT COUNT(*) AS total_count FROM stats')
    total = int(cur.fetchone()['total_count'])
    cur.execute('SELECT COUNT(*) AS ranked_count, MAX(r.ranked_at) AS latest_ranked_at '
                'FROM appeal_rankings r JOIN stats s ON s.id=r.appeal_id')
    ranking = cur.fetchone()
    return total, int(ranking['ranked_count']), ranking['latest_ranked_at']


def load_page(page, page_size):
    """Use the ranking index first; unranked records follow, ordered by ID.

    Counts and page queries share one InnoDB snapshot so a concurrent ranking
    commit cannot make them disagree within this request.
    """
    columns = projection(ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED'),
                         ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED'))
    offset = (page - 1) * page_size
    rows = []
    with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
        conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
        try:
            total, ranked, _ = counts(cur)
            if offset < ranked:
                limit = min(page_size, ranked - offset)
                cur.execute(f'SELECT {columns} FROM appeal_rankings r '
                            'JOIN stats s ON s.id=r.appeal_id '
                            'ORDER BY r.priority_score DESC, r.appeal_id DESC LIMIT %s OFFSET %s',
                            (limit, offset))
                rows.extend(cur.fetchall())
            unranked_offset = max(0, offset - ranked)
            remaining = page_size - len(rows)
            if remaining and unranked_offset < total - ranked:
                limit = min(remaining, total - ranked - unranked_offset)
                cur.execute(f'SELECT {columns} FROM stats s '
                            'LEFT JOIN appeal_rankings r ON r.appeal_id=s.id '
                            'WHERE r.appeal_id IS NULL ORDER BY s.id DESC LIMIT %s OFFSET %s',
                            (limit, unranked_offset))
                rows.extend(cur.fetchall())
            return rows, total, ranked
        finally:
            conn.rollback()  # Read-only work; release the consistent snapshot.


def unavailable(exc):
    log.warning('MySQL unavailable: %s (errno=%s)', type(exc).__name__, getattr(exc, 'errno', None))
    return HTTPException(503, 'Rankings database unavailable. Check backend configuration.', headers=HEADERS)


@router.get('/appeals', tags=['appeals'])
def get_appeals(page: int = Query(1, ge=1, le=2147483647),
                page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)):
    try:
        rows, total, ranked = load_page(page, page_size)
    except Exception as exc:
        raise unavailable(exc) from None
    headers = {**HEADERS, 'X-Page': str(page), 'X-Page-Size': str(page_size),
               'X-Total-Count': str(total), 'X-Total-Pages': str((total + page_size - 1) // page_size),
               'X-Ranked-Count': str(ranked)}
    # Preserve the old array response shape; pagination metadata lives in headers.
    response = JSONResponse(content=jsonable_encoder(rows[:page_size]), headers=headers)
    if len(response.body) > MAX_RESPONSE_BYTES:
        raise HTTPException(503, 'Page exceeds size limit; request a smaller page_size.', headers=HEADERS)
    return response


# The HTTP API uses the existing ranker as a separate local process. Its MySQL
# GET_LOCK also protects against concurrent manual CLI jobs and other workers.
# Job status is in memory; the actual rankings remain transactional in MySQL.
_job_lock = threading.Lock()
_job = None
_job_info = {'status': 'idle', 'started_at': None, 'finished_at': None,
             'force': None, 'exit_code': None}


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def is_loopback(host):
    if host == 'localhost':
        return True
    try:
        return ipaddress.ip_address(host or '').is_loopback
    except ValueError:
        return False


def require_sort_admin(request: Request):
    expected = os.getenv('APPEALS_SORT_TOKEN', '').strip()
    if len(expected) < 32:
        raise HTTPException(503, 'AI refresh is not configured.', headers=HEADERS)
    local = bool(request.client and is_loopback(request.client.host)
                 and is_loopback(request.url.hostname))
    if request.url.scheme != 'https' and not local:
        raise HTTPException(403, 'AI refresh requires HTTPS or a local SSH tunnel.', headers=HEADERS)
    auth = request.headers.get('authorization', '')
    scheme, _, supplied = auth.partition(' ')
    if scheme.lower() != 'bearer' or not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(401, 'Invalid AI refresh token.',
                            headers={**HEADERS, 'WWW-Authenticate': 'Bearer'})


def job_status_locked():
    if _job is not None and _job_info['status'] == 'running':
        code = _job.poll()
        if code is not None:
            _job_info.update(status='succeeded' if code == 0 else 'failed',
                             finished_at=utc_now(), exit_code=code)
    return dict(_job_info)


@router.post('/appeals/sort', tags=['appeals'], status_code=202)
def start_sort(request: Request, force: bool = False):
    require_sort_admin(request)
    global _job
    with _job_lock:
        status = job_status_locked()
        if status['status'] == 'running':
            # Idempotent while this process has an active job.
            return JSONResponse(status_code=202, content=status, headers=HEADERS)
        args = [sys.executable, '-m', 'app.ai']
        if force:
            args.append('--force')
        try:
            # No shell, no user-supplied command or SQL. Output inherits server.log.
            _job = subprocess.Popen(args, cwd=str(ai.ROOT), stdin=subprocess.DEVNULL,
                                    close_fds=True)
        except OSError:
            log.error('Could not launch AI refresh subprocess')
            raise HTTPException(503, 'Could not start AI refresh.', headers=HEADERS) from None
        _job_info.update(status='running', started_at=utc_now(), finished_at=None,
                         force=force, exit_code=None)
        return JSONResponse(status_code=202, content=dict(_job_info), headers=HEADERS)


@router.get('/appeals/sort/status', tags=['appeals'])
def sort_status(request: Request):
    require_sort_admin(request)
    with _job_lock:
        return JSONResponse(content=job_status_locked(), headers=HEADERS)


@router.get('/health', tags=['health'])
def health():
    try:
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
            try:
                total, ranked, latest = counts(cur)
            finally:
                conn.rollback()
    except Exception as exc:
        raise unavailable(exc) from None
    return {'status': 'ok', 'version': VERSION, 'storage': 'mysql',
            'total_count': total, 'ranked_count': ranked, 'latest_ranked_at': latest,
            'default_page_size': DEFAULT_PAGE_SIZE, 'max_page_size': MAX_PAGE_SIZE,
            'public_text_enabled': ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED'),
            'public_address_enabled': ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED'),
            'sort_enabled': len(os.getenv('APPEALS_SORT_TOKEN', '').strip()) >= 32}


@router.get('/hello', tags=['health'])
def hello(name: str = 'world'):
    return {'message': f'Hello, {name}!'}


# --- Grouped appeals; existing /appeals and sorting routes stay unchanged. ---
GROUP_FIELDS = ('group_id', 'problem_code', 'municipality', 'address',
    'first_appeal_date', 'last_appeal_date', 'complaint_count', 'ranked_count',
    'priority_score', 'window_days', 'grouped_at', 'reason')


def group_projection():
    # group_id is the ID of the first original complaint in the group.
    # Do not duplicate texts in the grouping tables. Read a bounded preview.
    text = ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED')
    address = ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED')
    fields = ['g.' + field for field in GROUP_FIELDS]
    fields.append('s.id AS representative_appeal_id')
    for key, expr, allowed in (
        ('source_subject', 'LEFT(s.subject, 160)', text),
        ('source_subsubject', 'LEFT(s.subsubject, 160)', text),
        ('source_description', 'LEFT(s.description, 500)', text),
        ('source_municipality', 's.municipality', text and address),
        ('source_address', 'LEFT(s.address, 512)', address),
    ):
        fields.append(f'{expr if allowed else "NULL"} AS {key}')
    return ', '.join(fields)


def public_group(row):
    row = dict(row)
    text_enabled = ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED')
    address_enabled = ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED')
    subject = row.pop('source_subject', None)
    subsubject = row.pop('source_subsubject', None)
    description = row.pop('source_description', None)
    municipality = row.pop('source_municipality', None)
    address = row.pop('source_address', None)
    row['title'] = ai.GROUP_LABELS.get(row['problem_code'], ai.GROUP_LABELS['unknown'])
    row['title_source'] = 'classification' if row['problem_code'] in ai.GROUP_LABELS and row['problem_code'] != 'unknown' else 'unknown'
    row['address_normalized'] = bool(address_enabled and row['address'] and row['reason'] != 'ambiguous_address')
    if address_enabled and not row['address_normalized'] and row['complaint_count'] == 1:
        row['address'] = address or None
    if address_enabled and text_enabled and not row['municipality']:
        row['municipality'] = municipality or None
    if not address_enabled:
        row['address'] = None
        row['municipality'] = None
    row['subject'] = subject if text_enabled else None
    row['subsubject'] = subsubject if text_enabled else None
    row['description'] = description if text_enabled else None
    if text_enabled and row['problem_code'] == 'unknown':
        # Never invent a category: show the original topic as the display label.
        generic = {'', 'прочее', 'иное', 'другое', 'другие вопросы', 'жкх', 'не указано'}
        for candidate in (subsubject, subject):
            if candidate and candidate.strip().casefold() not in generic:
                row['title'] = candidate.strip()
                row['title_source'] = 'source_topic'
                break
        if row['title_source'] == 'unknown' and description and description.strip():
            row['title'] = ' '.join(description.split())[:100]
            row['title_source'] = 'source_excerpt'
    if not text_enabled:
        row['municipality'] = None
        row['first_appeal_date'] = None
        row['last_appeal_date'] = None
    return row


def group_page_response(rows, total, page, page_size):
    headers = {**HEADERS, 'X-Page': str(page), 'X-Page-Size': str(page_size),
               'X-Total-Count': str(total), 'X-Total-Pages': str((total + page_size - 1) // page_size)}
    response = JSONResponse(content=jsonable_encoder(rows[:page_size]), headers=headers)
    if len(response.body) > MAX_RESPONSE_BYTES:
        raise HTTPException(503, 'Page exceeds size limit; request a smaller page_size.', headers=HEADERS)
    return response


def load_group_page(page, page_size, min_count):
    offset = (page - 1) * page_size
    with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
        conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
        try:
            cur.execute('SELECT COUNT(*) AS n FROM appeal_groups WHERE complaint_count >= %s', (min_count,))
            total = int(cur.fetchone()['n'])
            cur.execute(f'''SELECT {group_projection()} FROM appeal_groups g
                LEFT JOIN stats s ON s.id=g.group_id
                WHERE g.complaint_count >= %s
                ORDER BY g.priority_score DESC, g.complaint_count DESC, g.last_appeal_date DESC, g.group_id DESC
                LIMIT %s OFFSET %s''', (min_count, page_size, offset))
            return [public_group(row) for row in cur.fetchall()], total
        finally:
            conn.rollback()


@router.get('/appeals/groups', tags=['appeal groups'])
def get_appeal_groups(page: int = Query(1, ge=1, le=2147483647),
                      page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
                      min_count: int = Query(1, ge=1, le=2147483647)):
    """All saved groups, including singleton appeals; min_count=2 shows repeats."""
    try:
        rows, total = load_group_page(page, page_size, min_count)
    except Exception as exc:
        raise unavailable(exc) from None
    return group_page_response(rows, total, page, page_size)


@router.get('/appeals/groups/{group_id}', tags=['appeal groups'])
def get_appeal_group(group_id: int):
    try:
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            cur.execute(f'SELECT {group_projection()} FROM appeal_groups g LEFT JOIN stats s ON s.id=g.group_id WHERE g.group_id=%s', (group_id,))
            row = cur.fetchone()
    except Exception as exc:
        raise unavailable(exc) from None
    if row is None:
        raise HTTPException(404, 'Group not found. Refresh the groups list.', headers=HEADERS)
    return JSONResponse(content=jsonable_encoder(public_group(row)), headers=HEADERS)


def load_group_appeals(group_id, page, page_size):
    columns = projection(ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED'),
                         ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED'))
    with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
        conn.start_transaction(consistent_snapshot=True, isolation_level='REPEATABLE READ')
        try:
            cur.execute('SELECT group_id FROM appeal_groups WHERE group_id=%s', (group_id,))
            if cur.fetchone() is None:
                return None, 0
            # Join current stats so deleted source rows are never returned.
            cur.execute('''SELECT COUNT(*) AS n FROM appeal_group_members m
                JOIN stats s ON s.id=m.appeal_id WHERE m.group_id=%s''', (group_id,))
            total = int(cur.fetchone()['n'])
            cur.execute(f'''SELECT {columns} FROM appeal_group_members m
                JOIN stats s ON s.id=m.appeal_id
                LEFT JOIN appeal_rankings r ON r.appeal_id=s.id
                WHERE m.group_id=%s ORDER BY r.priority_score DESC, s.id DESC
                LIMIT %s OFFSET %s''', (group_id, page_size, (page-1)*page_size))
            return cur.fetchall(), total
        finally:
            conn.rollback()


@router.get('/appeals/groups/{group_id}/appeals', tags=['appeal groups'])
def get_group_appeals(group_id: int,
                      page: int = Query(1, ge=1, le=2147483647),
                      page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)):
    try:
        rows, total = load_group_appeals(group_id, page, page_size)
    except Exception as exc:
        raise unavailable(exc) from None
    if rows is None:
        raise HTTPException(404, 'Group not found. Refresh the groups list.', headers=HEADERS)
    return group_page_response(rows, total, page, page_size)


# Independent systemic analytics; old ranking and grouping routes are unchanged.
from app.systemic_api import router as systemic_router
router.include_router(systemic_router)
