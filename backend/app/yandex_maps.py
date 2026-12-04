"""Yandex map config and server-only geocoding for known MySQL buildings.
No coordinates from Yandex are persisted. Mount router under /api.
"""
from contextlib import closing
from datetime import datetime
import logging
import os
import re
import threading
import time
import unicodedata
from zoneinfo import ZoneInfo

import requests
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from app import ai
from app.systemic_api import require_access, HEADERS

router = APIRouter(prefix='/systemic', tags=['systemic map'])
log = logging.getLogger(__name__)
URL = 'https://geocode-maps.yandex.ru/v1/'
DISTRICTS = {
    '27503000': 'Багратионовский', '27506000': 'Гвардейский', '27507000': 'Гурьевский',
    '27510000': 'Зеленоградский', '27513000': 'Краснознаменский', '27514000': 'Неманский',
    '27515000': 'Нестеровский', '27516000': 'Озёрский', '27518000': 'Полесский',
    '27519000': 'Правдинский', '27527000': 'Славский', '27539000': 'Черняховский',
    '27701000': 'Калининград', '27705000': 'Балтийский', '27709000': 'Гусевский',
    '27711000': 'Ладушкинский', '27712000': 'Мамоновский', '27717000': 'Пионерский',
    '27725000': 'Светловский', '27730000': 'Советский', '27734000': 'Светлогорский',
    '27740000': 'Янтарный',
}
STREET_TYPES = {
    'ул': 'улица', 'улица': 'улица', 'пр-т': 'проспект', 'пр-кт': 'проспект',
    'просп': 'проспект', 'проспект': 'проспект', 'пер': 'переулок', 'переулок': 'переулок',
    'пл': 'площадь', 'площадь': 'площадь', 'наб': 'набережная', 'набережная': 'набережная',
    'б-р': 'бульвар', 'бул': 'бульвар', 'бульвар': 'бульвар', 'шоссе': 'шоссе',
    'проезд': 'проезд', 'тупик': 'тупик', 'аллея': 'аллея', 'тракт': 'тракт', 'линия': 'линия',
}
LATIN = dict(zip('abcehkmoptxy', 'авсенкмортху'))


def norm(value):
    s = unicodedata.normalize('NFKC', str(value or '').strip().lower()).replace('ё', 'е')
    s = re.sub(r'[\u2010-\u2015\u2212]', '-', s)
    return re.sub(r'\s+', ' ', s).strip(' ,;.')


def locality_name(value):
    return re.sub(r'^(?:город|г|поселок|пос|пгт|п|деревня|д|село|с|станция|ст)\.?\s+', '', norm(value))


def street_parts(value):
    words = norm(value).replace('.', ' ').split()
    if not words:
        return None
    first, last = STREET_TYPES.get(words[0]), STREET_TYPES.get(words[-1])
    if first and last and len(words) > 1:
        return None
    name = ' '.join(words[1:] if first else words[:-1] if last else words)
    return (first or last or '', name) if name else None


def street_matches(a, b):
    return bool(a and b and a[1] == b[1] and (not a[0] or not b[0] or a[0] == b[0]))


def house_no(value):
    s = re.sub(r'^(?:(?:дом|д)\.?\s*|№\s*)(?=\d)', '', norm(value))
    s = re.sub(r'(\d)([abcehkmoptxy])(?=\s|/|$)', lambda m: m[1]+LATIN[m[2]], s)
    s = re.sub(r'\s*(?:корпус|корп|к)\.?\s*(?=\d)', ' корп ', s)
    s = re.sub(r'\s*(?:строение|стр|с)\.?\s*(?=\d)', ' стр ', s)
    s = re.sub(r'\s+', ' ', re.sub(r'\s*/\s*', '/', s)).strip()
    return s if re.fullmatch(r'\d+[а-яa-z]?(?:/\d+[а-яa-z]?)?(?: (?:корп|стр) \d+[а-яa-z]?)*', s) else None


def make_target(house):
    m = str(house.get('municipality') or '').strip()
    code = m[:8] if re.fullmatch(r'27\d{6}(?:\d{3})?', m) else ''
    district = DISTRICTS.get(code)
    text = norm(house.get('address'))
    city = code == '27701000' or locality_name(m) == 'калининград'
    if not text or len(text) > 512 or (not district and not city):
        return None
    match = re.fullmatch(r'(.*),\s*д\.?\s*(.+)', text)
    if not match:
        return None
    parts = [p.strip() for p in match[1].split(',') if p.strip()]
    if not parts:
        return None
    road = parts.pop()
    street, number = street_parts(road), house_no(match[2])
    if not street or not number:
        return None
    prefix = [s for s in parts if s not in {'калининградская область', 'калининградская обл', 'россия', norm(m)}
              and not (district and s.startswith(norm(district)+' ') and re.search(r'(?:район|округ)$', s))]
    locality = locality_name(prefix[-1]) if prefix else 'калининград' if city else ''
    if city and locality != 'калининград':
        return None
    area = 'Калининград' if city else district+(' городской округ' if code.startswith('277') else ' муниципальный округ')
    query = ', '.join(['Россия', 'Калининградская область', area, *([] if city else prefix), road, 'дом '+number])
    return dict(query=query, street=street, number=number, locality=locality, district=norm(district or 'Калининград'), city=city, provisional=not locality)


def parse_geocode(body, target):
    try:
        rows = body['response']['GeoObjectCollection']['featureMember']
    except (TypeError, KeyError):
        raise ValueError('Invalid geocoder response') from None
    if not isinstance(rows, list):
        raise ValueError('Invalid geocoder response')
    candidates = []
    for entry in rows:
        if not isinstance(entry, dict):
            continue
        try:
            obj = entry['GeoObject']
            meta = obj['metaDataProperty']['GeocoderMetaData']
            if meta['kind'] != 'house' or meta['precision'] != 'exact':
                continue
            addr = meta['Address']
            if addr.get('country_code') not in (None, '', 'RU'):
                continue
            components = addr['Components']
            if not isinstance(components, list):
                continue
            def get(kind):
                return [c.get('name') for c in components if isinstance(c, dict) and c.get('kind') == kind and isinstance(c.get('name'), str)]
            if not any(norm(x) == 'калининградская область' for x in get('province')):
                continue
            if not any(street_matches(target['street'], street_parts(x)) for x in get('street')):
                continue
            if not any(house_no(x) == target['number'] for x in get('house')):
                continue
            if target['locality'] and target['locality'] not in map(locality_name, get('locality')):
                continue
            if not target['city'] and not any(norm(x) == target['district'] or norm(x).startswith(target['district']+' ') for x in get('area')+get('district')+get('province')):
                continue
            lon, lat = map(float, obj['Point']['pos'].split())
            if not (54.2 <= lat <= 55.35 and 19.5 <= lon <= 22.95):
                continue
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        if not any(abs(lat-p[0]) < 1e-6 and abs(lon-p[1]) < 1e-6 for p in candidates):
            candidates.append([lat, lon])
    return {'pos': candidates[0], 'provisional': target['provisional']} if len(candidates) == 1 else None


def error(code, detail):
    return HTTPException(code, detail, headers=HEADERS)


def keys():
    public = os.getenv('YANDEX_MAP_KEY', '').strip()
    private = os.getenv('YANDEX_GEOCODER_KEY', '').strip()
    if not public:
        raise error(503, 'На сервере не настроен YANDEX_MAP_KEY.')
    if public == private:
        raise error(503, 'Ключи карты и геокодера должны быть разными.')
    return public, private


# Basic quota protection for a single uvicorn worker. Not a substitute for provider
# limits/authentication: counters reset on restart and are not shared by workers.
_guard = threading.Lock()
_budget_day = None
_used = 0
_next_at = 0.0


def reserve_request():
    global _budget_day, _used, _next_at
    try:
        limit = int(os.getenv('YANDEX_GEOCODER_DAILY_LIMIT', '800'))
        if not 1 <= limit <= 1000:
            raise ValueError
    except ValueError:
        raise error(503, 'YANDEX_GEOCODER_DAILY_LIMIT должен быть от 1 до 1000.') from None
    today = datetime.now(ZoneInfo('Europe/Kaliningrad')).date()
    if today != _budget_day:
        _budget_day, _used = today, 0
    if _used >= limit:
        raise error(429, 'Достигнут дневной лимит геокодирования на сервере.')
    time.sleep(max(0.0, _next_at-time.monotonic()))
    _used += 1
    _next_at = time.monotonic()+0.3


def lookup(target, key):
    if not _guard.acquire(blocking=False):
        raise error(429, 'Уже выполняется запрос геокодирования. Повторите поиск позже.')
    try:
        reserve_request()
        params = dict(apikey=key, geocode=target['query'], lang='ru_RU', format='json',
                      results=10, bbox='19.5,54.2~22.95,55.35', rspn=1)
        try:
            response = requests.get(URL, params=params, timeout=(5, 15), allow_redirects=False)
        except requests.RequestException:
            # Never include upstream URL, response text, API key, or address in errors.
            raise error(502, 'Нет соединения сервера с Геокодером Яндекса.') from None
        if response.status_code != 200:
            log.warning('Yandex geocoder returned HTTP %s', response.status_code)
            if response.status_code == 429:
                raise error(429, 'Достигнут лимит запросов Яндекса.')
            if response.status_code in (401, 403):
                raise error(502, 'Яндекс отклонил ключ геокодера. Проверьте продукт, тариф и разрешённый IP сервера.')
            raise error(502, f'Геокодер Яндекса вернул HTTP {response.status_code}.')
        try:
            return parse_geocode(response.json(), target)
        except (ValueError, TypeError):
            raise error(502, 'Некорректный ответ Геокодера Яндекса.') from None
    finally:
        _guard.release()


@router.get('/map/config')
def map_config(request: Request):
    require_access(request)
    public, _ = keys()
    # The JS key is inherently public. Never return the HTTP geocoding key.
    return JSONResponse({'map_key': public}, headers=HEADERS)


@router.post('/houses/{building_key}/geocode')
def geocode(request: Request, building_key: str):
    require_access(request)
    _, key = keys()
    if not key:
        raise error(503, 'На сервере не настроен YANDEX_GEOCODER_KEY.')
    if not re.fullmatch(r'[0-9a-f]{64}', building_key):
        raise error(404, 'Дом не найден.')
    try:
        # Only known normalized buildings, never an address or URL from the caller.
        with closing(ai.connect()) as conn, closing(conn.cursor(dictionary=True)) as cur:
            cur.execute('SELECT municipality,address FROM systemic_buildings WHERE building_key=%s', (building_key,))
            house = cur.fetchone()
    except Exception as exc:
        log.warning('Map database error: %s', type(exc).__name__)
        raise error(503, 'Не удалось прочитать адрес дома из MySQL.') from None
    if house is None:
        raise error(404, 'Дом не найден.')
    target = make_target(house)
    result = lookup(target, key) if target else None
    return JSONResponse({'result': result}, headers=HEADERS)
