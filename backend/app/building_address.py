"""Normalize reviewed building addresses; no apartment data in output."""
import re
import unicodedata

def normalized_text(value):
    return re.sub(r'\s+', ' ', str(value or '').casefold().replace('ё', 'е')).strip()


# Recognize common Russian address notations, not just exact string equality.
# Retain locality, street type and корпус/строение. Never guess a missing house.
_ADDRESS_WORDS = (
    (r'(?<!\w)(?:город\s+|г(?:\.\s*|\s+))(?=[а-яa-z])', ''),
    (r'(?<!\w)(?:улица\s+|ул(?:\.\s*|\s+))(?=[а-яa-z0-9])', 'ул '),
    (r'(?<!\w)(?:проспект|пр-т|просп)\.?\s+', 'проспект '),
    (r'(?<!\w)(?:переулок|пер)\.?\s+', 'пер '),
    (r'(?<!\w)(?:площадь|пл)\.?\s+', 'пл '),
    (r'(?<!\w)(?:набережная|наб)\.?\s+', 'наб '),
    (r'(?<!\w)(?:бульвар|бул|б-р)\.?\s+', 'бульвар '),
    (r'(?<!\w)(?:дом|д)\.?\s*(?=\d)', 'д '),
    (r'(?<!\w)(?:корпус|корп|к)\.?\s*(?=\d)', 'корп '),
    (r'(?<!\w)(?:строение|стр)\.?\s*(?=\d)', 'стр '),
)
_HOUSE_NUMBER = r'\d+[а-яa-z]?(?:/\d+[а-яa-z]?)?'
_HOUSE_END = re.compile(r'(?P<house>' + _HOUSE_NUMBER + r')(?P<extra>(?:[ ,]+(?:корп|стр) ' + _HOUSE_NUMBER + r')*)$')
_UNIT = re.compile(r'(?:[ ,;]+)(?:квартира|кварт|кв|офис|помещение|пом|комната|комн|подъезд|этаж)(?:\.\s*|\s+|(?=\d))\s*(?:№\s*)?(?:\d+[а-яa-z]?|\[скрыто\]|\[удалено\]|\*+|хх+|не указан[ао]?)(?=$|[ ,;.])', re.I)
_STREET_TYPE = r'(?:ул|проспект|пер|пл|наб|бульвар|шоссе|проезд|тупик|аллея)'


def normalize_building(address, municipality):
    """Use an explicit building from the structured address, never guess from text."""
    m = normalized_text(municipality)
    a = normalized_text(address)
    if not m or not a or len(a) > 512 or m in {'0', 'null', 'none', '-'}:
        return None
    # Drop a recognized apartment/office/entrance suffix, including anonymized values.
    # Reject suspicious tails that could name a different building.
    unit = _UNIT.search(a)
    if unit:
        tail = a[unit.start():]
        if _UNIT.sub('', tail).strip(' ,;.'):
            return None
        a = a[:unit.start()]
    if re.search(r'\b(?:кв|квартира|кварт|офис|помещение|подъезд|этаж|комната)\b', a):
        return None
    if re.match(r'^(?:г\.\s*|г\s+|город\s+)[^,]+,\s*(?:д\.|дом)\s*\d', a):
        return None
    # Postal code, whitespace and common abbreviations. Keep settlement and street type.
    a = re.sub(r'^\d{6}\s*[, ]+', '', a)
    a = re.sub(r'№\s*(?=\d)', '', a)
    for pattern, replacement in _ADDRESS_WORDS:
        a = re.sub(pattern, replacement, a)
    a = re.sub(r'\s*,\s*', ', ', a).strip(' ,;.')
    a = re.sub(r'\s+', ' ', a)
    h = _HOUSE_END.search(a)
    if not h:
        return None
    before = a[:h.start()]
    if re.search(r'(?:^|[ ,])д $', before):
        street = re.sub(r'(?:^|[ ,])д $', '', before).strip(' ,')
    elif before.endswith(', '):
        street = before[:-2].strip(' ,')
    elif before.endswith(' ') and re.search(r'(?:^|, )' + _STREET_TYPE + r'\s+\S', before):
        # "ул. Новая 8в" is usable if the street type is explicit.
        street = before.strip(' ,')
    else:
        return None
    street = re.sub(r'\s+', ' ', street)
    if (not re.search(r'[а-яa-z]', street) or not street
            or re.search(r'\b(?:кв|квартира|офис|помещение|подъезд|этаж|д|корп|стр)\b', street)
            or re.search(r',\s*' + _HOUSE_NUMBER + r'$', street)
            or ';' in street or '\n' in street):
        return None
    extra = re.sub(r'[ ,]+', ' ', h.group('extra')).strip()
    canonical = f"{street}, д. {h.group('house')}" + (f' {extra}' if extra else '')
    return (m, canonical) if len(canonical) <= 512 else None

