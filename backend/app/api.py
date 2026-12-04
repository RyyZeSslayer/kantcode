"""API routes."""

from fastapi import APIRouter
from functools import lru_cache
from pathlib import Path

import pyarrow.parquet as pq

router = APIRouter()

APPEALS_PATH = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "appeals.parquet"
)


@lru_cache(maxsize=1)
def load_appeals() -> list[dict]:
    return pq.read_table(APPEALS_PATH).to_pylist()


@router.get("/appeals", tags=["appeals"])
def get_appeals() -> list[dict]:
    return load_appeals()


@router.get("/health", tags=["health"])
def health() -> dict:
    """Simple health-check endpoint used to verify backend/frontend connectivity."""
    return {"status": "ok", "message": "Backend is up and running!"}


@router.get("/hello", tags=["health"])
def hello(name: str = "world") -> dict:
    """Greeting endpoint with an optional query parameter."""
    return {"message": f"Hello, {name}!"}





