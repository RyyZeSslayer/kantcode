"""MRK administrators and inspectors share assigned appeals."""
import os
import secrets
from contextlib import closing

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from pydantic import BaseModel

from app.ai import connect

router = APIRouter(prefix='/workspace')
basic = HTTPBasic()
inspector_transitions = {
    'assigned': {'work'}, 'work': {'closed'},
    'escalated': {'closed'}, 'reported': {'closed'},
}
transitions = {
    'inspector': inspector_transitions,
    'admin': {**inspector_transitions, 'new': {'assigned'}},
}



def role(credentials: HTTPBasicCredentials = Depends(basic)):
    if credentials.username in transitions:
        expected = os.getenv('HOUSING_' + credentials.username.upper() + '_SECRET', '')
        if len(expected) >= 24 and secrets.compare_digest(expected.encode(), credentials.password.encode()):
            return credentials.username
    raise HTTPException(401, 'Неверные данные рабочего кабинета')


@router.get('/cases')
def cases(response: Response, before: int = Query(0, ge=0), actor: str = Depends(role)):
    response.headers['Cache-Control'] = 'no-store'
    join = 'LEFT JOIN' if actor == 'admin' else 'JOIN'
    with closing(connect()) as db, closing(db.cursor(dictionary=True)) as cur:
        cur.execute(f"""SELECT s.id,s.appeal_date,s.subject,s.subsubject,s.address,
                         COALESCE(c.status,'new') AS status,COALESCE(c.revision,0) AS revision
                         FROM stats s {join} housing_cases c ON c.appeal_id=s.id
                         WHERE (%s=0 OR s.id<%s) ORDER BY s.id DESC LIMIT 51""", (before,before))
        rows = cur.fetchall()
    return {'rows': rows[:50], 'next': rows[49]['id'] if len(rows)>50 else None}


class Change(BaseModel):
    status: str
    revision: int


@router.post('/cases/{appeal_id}')
def update(appeal_id: int, change: Change, actor: str = Depends(role)):
    with closing(connect()) as db, closing(db.cursor()) as cur:
        db.start_transaction()
        cur.execute('SELECT id FROM stats WHERE id=%s FOR UPDATE', (appeal_id,))
        if not cur.fetchone():
            raise HTTPException(404)
        cur.execute('SELECT status, revision FROM housing_cases WHERE appeal_id=%s FOR UPDATE', (appeal_id,))
        old = cur.fetchone()
        if not old and actor=='inspector':
            raise HTTPException(404)
        status, revision = old or ('new', 0)
        if revision != change.revision:
            raise HTTPException(409, 'Карточка уже изменилась')
        if change.status not in transitions[actor].get(status, set()):
            raise HTTPException(403)
        if old:
            cur.execute('UPDATE housing_cases SET status=%s,revision=revision+1 WHERE appeal_id=%s', (change.status,appeal_id))
        else:
            cur.execute('INSERT INTO housing_cases (appeal_id,status) VALUES (%s,%s)', (appeal_id,change.status))
        db.commit()
    return {'revision': revision+1}
