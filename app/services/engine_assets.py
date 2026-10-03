"""
Stockfish WebAssembly assets.

The engine runs in the browser (a Web Worker), so the server only has to
serve the stockfish.js loader and its .wasm file from the same origin.
They are GPLv3 and ~7 MB, so instead of committing them we download them
once from a public npm CDN into settings.ENGINE_DIR.

Run manually with:  python -m app.services.engine_assets
"""

from pathlib import Path

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

ENGINE_FILES = ("stockfish-18-lite-single.js", "stockfish-18-lite-single.wasm")
CDN_TEMPLATES = (
    "https://cdn.jsdelivr.net/npm/stockfish@{version}/bin/{name}",
    "https://unpkg.com/stockfish@{version}/bin/{name}",
)


def engine_ready(engine_dir: Path | None = None) -> bool:
    """Return True when every engine file is present and non-empty."""
    engine_dir = engine_dir or settings.ENGINE_DIR
    return all((engine_dir / name).is_file() and (engine_dir / name).stat().st_size > 0
               for name in ENGINE_FILES)


def download_engine(engine_dir: Path | None = None, version: str | None = None) -> bool:
    """
    Download the Stockfish files if missing.

    Returns:
        True if the engine is available afterwards, False otherwise.
    """
    engine_dir = engine_dir or settings.ENGINE_DIR
    version = version or settings.STOCKFISH_VERSION
    engine_dir.mkdir(parents=True, exist_ok=True)

    for name in ENGINE_FILES:
        target = engine_dir / name
        if target.is_file() and target.stat().st_size > 0:
            continue
        for template in CDN_TEMPLATES:
            url = template.format(version=version, name=name)
            try:
                logger.info("A descarregar %s", url)
                with httpx.stream("GET", url, follow_redirects=True, timeout=60) as response:
                    response.raise_for_status()
                    partial = target.with_suffix(target.suffix + ".part")
                    with partial.open("wb") as fh:
                        for chunk in response.iter_bytes():
                            fh.write(chunk)
                    partial.replace(target)
                break
            except httpx.HTTPError as exc:
                logger.warning("Falhou %s: %s", url, exc)
        else:
            logger.error("Não foi possível descarregar %s", name)
            return False
    return True


if __name__ == "__main__":
    ok = download_engine()
    print("Stockfish pronto." if ok else "Falhou o download do Stockfish.")
    raise SystemExit(0 if ok else 1)
