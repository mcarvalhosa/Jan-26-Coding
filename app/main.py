"""
FastAPI application entry point.

This module creates and configures the FastAPI application instance,
sets up middleware, includes routers, and configures logging.
"""

from fastapi import FastAPI

from app.api import health
from app.core.config import settings
from app.core.logging import setup_logging

# Initialize logging before creating the app
setup_logging()

# Create FastAPI application instance
app = FastAPI(
    title=settings.APP_NAME,
    description="FastAPI application scaffold",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# Include API routers with prefix
app.include_router(health.router, prefix="/api", tags=["health"])


@app.get("/")
async def root() -> dict[str, str]:
    """
    Root endpoint.
    
    Returns:
        Welcome message with application name
    """
    return {
        "message": f"Welcome to {settings.APP_NAME}",
        "status": "running"
    }

