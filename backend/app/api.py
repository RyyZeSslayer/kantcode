"""API routes. The public route can never load or return the full database."""
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from app import ai

router = APIRouter()


def cache_state():
    # Manual refresh mode: serve the last valid ranking until replaced.
    data = ai.read_cache()
    if data is None:
        return None, 'EMPTY'
    return data, 'HIT'


@router.get('/appeals', tags=['appeals'])
def get_appeals():
    data, status = cache_state()
    headers = {'X-Backend-Version': ai.VERSION, 'X-Appeals-Cache': status,
               'Cache-Control': 'no-store'}
    if data is None:
        raise HTTPException(status_code=503, detail='Ranking not ready. Run python -m app.ai on the server.',
                            headers={**headers, 'Retry-After': '60'})
    # Hard cap, independent of all environment settings and model output.
    result = JSONResponse(content=data['appeals'][:5], headers=headers)
    if len(result.body) > ai.MAX_CACHE_BYTES:
        raise HTTPException(status_code=503, detail='Ranking cache exceeds size limit.', headers=headers)
    return result


@router.get('/health', tags=['health'])
def health():
    data, status = cache_state()
    return {'status': 'ok', 'version': ai.VERSION, 'source': 'mysql+gigachat',
            'max_appeals': ai.TOP_N, 'cache': status, 'mode': ai.mode(),
            'ranked_count': len(data['appeals']) if data else 0,
            'scanned_rows': data['scanned'] if data else None,
            'checked_at': data['checked_at'] if data else None,
            'ai_input_mode': data.get('ai_input_mode', 'unknown') if data else None}


@router.get('/hello', tags=['health'])
def hello(name: str = 'world'):
    return {'message': f'Hello, {name}!'}


