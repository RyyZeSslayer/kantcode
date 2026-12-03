"""API routes."""

from fastapi import APIRouter

router = APIRouter()


@router.get("/health", tags=["health"])
def health() -> dict:
    """Simple health-check endpoint used to verify backend/frontend connectivity."""
    return {"status": "ok", "message": "Backend is up and running!"}


@router.get("/hello", tags=["health"])
def hello(name: str = "world") -> dict:
    """Greeting endpoint with an optional query parameter."""
    return {"message": f"Hello, {name}!"}
