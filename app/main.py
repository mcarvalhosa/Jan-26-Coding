"""
FastAPI application entry point.

This module creates and configures the FastAPI application instance,
sets up middleware, includes routers, and configures logging.
"""

import asyncio
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.api import analysis, health
from app.core.config import settings
from app.core.logging import get_logger, setup_logging
from app.services.engine_assets import download_engine, engine_ready

# Initialize logging before creating the app
setup_logging()
logger = get_logger(__name__)

STATIC_DIR = Path(__file__).parent / "static"
mimetypes.add_type("application/wasm", ".wasm")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Fetch Stockfish in the background so the server starts immediately;
    # the UI polls /api/status until the engine is ready.
    task = None
    if settings.ENGINE_AUTO_DOWNLOAD and not engine_ready():
        logger.info("Stockfish em falta: a descarregar para %s", settings.ENGINE_DIR)
        task = asyncio.create_task(asyncio.to_thread(download_engine))
    yield
    if task is not None and not task.done():
        task.cancel()


# Create FastAPI application instance
app = FastAPI(
    title=settings.APP_NAME,
    description="Treinador de xadrez com análise em tempo real",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Include API routers with prefix
app.include_router(health.router, prefix="/api", tags=["health"])
app.include_router(analysis.router, prefix="/api", tags=["analysis"])

# Engine files are downloaded at runtime into this (gitignored) directory.
settings.ENGINE_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/engine", StaticFiles(directory=settings.ENGINE_DIR), name="engine")
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
