"""FastAPI application entry point."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import router as api_router

app = FastAPI(
    title="kantcode API",
    description="Backend skeleton for the kantcode full-stack app.",
    version="0.1.0",
)

# CORS: allow the Vite dev server (and common local ports) to call the API.
# In production, replace the list with your real frontend origin(s).
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix="/api")


@app.get("/", tags=["root"])
def read_root() -> dict:
    return {"name": "kantcode API", "docs": "/docs"}
