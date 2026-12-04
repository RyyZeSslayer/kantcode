    
  
"""FastAPI entry point: uvicorn app.main:app --host 0.0.0.0 --port 8000"""
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api import router
from app.ai import VERSION

app = FastAPI(title='kantcode AI Appeals API', version='3.0.0')
origins = ['http://localhost:5173', 'http://127.0.0.1:5173',
           'http://localhost:3000', 'http://127.0.0.1:3000']
origins += [x.strip().rstrip('/') for x in os.getenv('FRONTEND_ORIGINS', '').split(',') if x.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True,
                   allow_methods=['GET'], allow_headers=['*'],
                   expose_headers=['X-Backend-Version', 'X-Appeals-Cache'])
app.include_router(router, prefix='/api')


@app.get('/')
def root():
    return {'name': 'kantcode API', 'version': VERSION, 'docs': '/docs'}



