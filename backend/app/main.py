"""FastAPI entry point: uvicorn app.main:app --host 0.0.0.0 --port 8000"""
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api import router, VERSION, PAGE_HEADERS

app = FastAPI(title='kantcode AI Appeals API', version='5.0.0')
origins = ['http://localhost:5173', 'http://127.0.0.1:5173',
           'http://localhost:3000', 'http://127.0.0.1:3000']
origins += [x.strip().rstrip('/') for x in os.getenv('FRONTEND_ORIGINS', '').split(',') if x.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True,
                   allow_methods=['GET', 'POST'], allow_headers=['Authorization', 'Content-Type'],
                   expose_headers=PAGE_HEADERS)
app.include_router(router, prefix='/api')


@app.get('/')
def root():
    return {'name': 'kantcode API', 'version': VERSION, 'docs': '/docs'}

from app.workspace import router as workspace_router
app.include_router(workspace_router, prefix='/api')

from app.yandex_maps import router as yandex_router

app.include_router(yandex_router, prefix='/api')
