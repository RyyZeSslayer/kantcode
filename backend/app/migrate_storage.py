"""Private, transactional import for resident appeals or a browser export."""
import argparse
import base64
from collections import Counter
from datetime import date
import hashlib
import json
import os
from pathlib import Path

FIELDS = ('subject', 'subsubject', 'municipality', 'description', 'answer',
          'appeal_date', 'applicant_name', 'gender_estimate', 'address', 'agency')


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def appeal_rows(data):
    if not isinstance(data, list):
        raise ValueError('Ожидается массив обращений')
    occurrences = Counter()
    for i, record in enumerate(data, 1):
        if not isinstance(record, dict) or set(record) - set(FIELDS):
            raise ValueError(f'Строка {i}: проверьте набор полей')
        values = [record.get(field) for field in FIELDS]
        if any(v is not None and not isinstance(v, str) for v in values):
            raise ValueError(f'Строка {i}: ожидаются строки или null')
        if not record.get('description') or not record.get('appeal_date'):
            raise ValueError(f'Строка {i}: нет описания или даты')
        try:
            if date.fromisoformat(record['appeal_date']).isoformat() != record['appeal_date']:
                raise ValueError
        except ValueError:
            raise ValueError(f'Строка {i}: неверная дата') from None
        digest = hashlib.sha256(canonical(values).encode()).digest()
        occurrences[digest] += 1
        yield digest, occurrences[digest], values


def browser_snapshot(data):
    if not isinstance(data, dict) or data.get('format') != 'pulse-browser-v1':
        raise ValueError('Ожидается экспорт из migrate.html')
    state = data['state']
    if not isinstance(state,dict) or not all(isinstance(state.get(k),list) for k in ('problems','events','letters')):
        raise ValueError('Неверный формат рабочей базы')
    files = {}
    for item in data['files']:
        key = item['key']
        if not isinstance(key,str) or not key or key in files:
            raise ValueError('Некорректный ключ вложения')
        files[key] = (item['type'],base64.b64decode(item['data'], validate=True))
    attachments = [f for p in state['problems'] for r in p.get('reports',[]) for f in r.get('files',[])]
    attachments.extend(f for letter in state['letters'] for f in letter.get('attachments',[]))
    attachments.extend(f for draft in state.get('letterDraftFiles',{}).values() for f in draft)
    if any(not f.get('demoSheet') and f.get('key') not in files for f in attachments):
        raise ValueError('Экспорт не содержит все вложения, на которые ссылаются дела или письма')
    document = canonical(state)
    manifest = [(k,t,hashlib.sha256(blob).hexdigest()) for k,(t,blob) in sorted(files.items())]
    digest = hashlib.sha256(canonical([document,manifest]).encode()).digest()
    return digest, document, files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind',choices=['appeals','browser'])
    parser.add_argument('file',type=Path)
    parser.add_argument('--source',help='Постоянное имя набора исторических данных')
    parser.add_argument('--apply',action='store_true')
    args = parser.parse_args()
    data = json.loads(args.file.read_text(encoding='utf-8-sig'))
    if args.kind == 'appeals':
        if not args.source or len(args.source)>128:
            parser.error('Для обращений задайте --source (до 128 символов)')
        rows=list(appeal_rows(data))
        print(f'Проверено обращений: {len(rows)}')
    else:
        digest, document, files = browser_snapshot(data)
        print(f'Проверено дел: {len(data["state"]["problems"])}; файлов: {len(files)}')
    if not args.apply:
        return
    if not os.getenv('MYSQL_DATABASE'):
        parser.error('Укажите целевую MYSQL_DATABASE')
    from app.ai import connect
    from contextlib import closing
    with closing(connect()) as db, closing(db.cursor()) as cur:
        db.start_transaction()
        required = ('stats', 'pulse_import_rows') if args.kind == 'appeals' else ('pulse_browser_snapshots', 'pulse_snapshot_files')
        for table in required:
            cur.execute('SELECT engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=%s', (table,))
            engine = cur.fetchone()
            if not engine or engine[0] != 'InnoDB':
                raise ValueError(f'Требуется таблица InnoDB: {table}')
        if args.kind == 'appeals':
            cur.execute('SELECT 1 FROM stats s WHERE NOT EXISTS (SELECT 1 FROM pulse_import_rows i WHERE i.appeal_id=s.id) LIMIT 1')
            if cur.fetchone():
                raise ValueError('В stats уже есть обращения из другого источника. Сначала сверьте наборы или используйте отдельную базу.')
            inserted=0
            sql='INSERT INTO stats ('+','.join(FIELDS)+') VALUES ('+','.join(['%s']*len(FIELDS))+')'
            for key, occurrence, values in rows:
                identity=(args.source,key,occurrence)
                cur.execute('INSERT INTO pulse_import_rows(source_name,row_hash,occurrence) VALUES (%s,%s,%s) ON DUPLICATE KEY UPDATE occurrence=VALUES(occurrence)',identity)
                cur.execute('SELECT appeal_id FROM pulse_import_rows WHERE source_name=%s AND row_hash=%s AND occurrence=%s FOR UPDATE',identity)
                if cur.fetchone()[0] is not None:
                    continue
                cur.execute(sql,values)
                cur.execute('UPDATE pulse_import_rows SET appeal_id=%s WHERE source_name=%s AND row_hash=%s AND occurrence=%s',(cur.lastrowid,*identity))
                inserted+=1
        else:
            cur.execute('INSERT INTO pulse_browser_snapshots(snapshot_hash,workspace_state) VALUES (%s,%s) ON DUPLICATE KEY UPDATE snapshot_hash=VALUES(snapshot_hash)',(digest,document))
            for key,(mime,blob) in files.items():
                cur.execute('INSERT INTO pulse_snapshot_files(snapshot_hash,file_key,mime_type,content) VALUES (%s,%s,%s,%s) ON DUPLICATE KEY UPDATE file_key=VALUES(file_key)',(digest,key,mime,blob))
        db.commit()
        print(f'Добавлено обращений: {inserted}' if args.kind=='appeals' else 'Снимок сохранён: '+digest.hex())


if __name__ == '__main__':
    main()
