"""
Health check API endpoints.

This router provides endpoints for monitoring application health
and status, useful for load balancers and monitoring systems.
"""

from fastapi import APIRouter

# Create router instance
router = APIRouter()


@router.get("/health")
async def health_check() -> dict[str, str]:
    """
    Health check endpoint.
    
    Returns a simple status response indicating the API is operational.
    Useful for health checks, load balancers, and monitoring.
    
    Returns:
        Dictionary with status key set to "ok"
    """
    return {"status": "ok"}

