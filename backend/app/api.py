"""Read at most five saved MySQL rankings. No AI calls from HTTP requests."""
from contextlib import closing
import logging

from fastapi import APIRouter, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app import ai

router = APIRouter()
log = logging.getLogger(__name__)
HEADERS = {'X-Backend-Version': ai.VERSION, 'Cache-Control': 'no-store'}


def top_query(show_text, show_address):
    # Only fixed, allowlisted expressions; no client-supplied SQL.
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
    columns = [f'{expr if show_text else "NULL"} AS {name}' for name, expr in fields.items()]
    columns.append(('LEFT(s.address, 512)' if show_address else 'NULL') + ' AS address')
    return ("SELECT s.id, " + ', '.join(columns) + ", r.priority_score, r.ranked_at "
            "FROM appeal_rankings r JOIN stats s ON s.id=r.appeal_id "
            "ORDER BY r.priority_score DESC, r.appeal_id DESC LIMIT 5")


def load_top():
    sql = top_query(ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED'),
                    ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED'))
    with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
        cur.execute(sql)
        rows = cur.fetchall()
    return rows[:ai.TOP_N]


def unavailable(exc):
    # Never include SQL parameters, appeal content, or credentials in logs or HTTP errors.
    log.warning('MySQL unavailable: %s (errno=%s)', type(exc).__name__, getattr(exc, 'errno', None))
    return HTTPException(503, 'Rankings database unavailable. Check backend configuration.', headers=HEADERS)


@router.get('/appeals', tags=['appeals'])
def get_appeals():
    try:
        rows = load_top()[:ai.TOP_N]
    except Exception as exc:
        raise unavailable(exc) from None
    if not rows:
        raise HTTPException(503, 'No saved rankings. Run python -m app.ai on the server.', headers=HEADERS)
    response = JSONResponse(content=jsonable_encoder(rows), headers=HEADERS)
    if len(response.body) > ai.MAX_RESPONSE_BYTES:
        raise HTTPException(503, 'Ranked response exceeds size limit.', headers=HEADERS)
    return response


@router.get('/health', tags=['health'])
def health():
    # Check database readiness, not GigaChat. The ranking date is UTC.
    try:
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            cur.execute('SELECT COUNT(*) AS ranked_count, MAX(r.ranked_at) AS latest_ranked_at '
                        'FROM appeal_rankings r JOIN stats s ON s.id=r.appeal_id')
            status = cur.fetchone()
    except Exception as exc:
        raise unavailable(exc) from None
    return {'status': 'ok', 'version': ai.VERSION, 'storage': 'mysql', 'max_appeals': ai.TOP_N,
            'ranked_count': status['ranked_count'], 'latest_ranked_at': status['latest_ranked_at'],
            'public_text_enabled': ai.enabled('APPEALS_PUBLIC_TEXT_REVIEWED'),
            'public_address_enabled': ai.enabled('APPEALS_PUBLIC_ADDRESS_REVIEWED')}


@router.get('/hello', tags=['health'])
def hello(name: str = 'world'):
    return {'message': f'Hello, {name}!'}
