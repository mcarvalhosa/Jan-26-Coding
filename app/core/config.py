"""
Application configuration using pydantic-settings.

This module loads environment variables and provides type-safe configuration
access throughout the application.
"""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """
    Application settings loaded from environment variables.

    Attributes:
        APP_NAME: Name of the application
        ENV: Environment (e.g., 'development', 'production')
        LOG_LEVEL: Logging level (e.g., 'INFO', 'DEBUG', 'WARNING')
        ENGINE_DIR: Where the Stockfish WebAssembly files are cached
        ENGINE_AUTO_DOWNLOAD: Download Stockfish on startup if it is missing
        STOCKFISH_VERSION: npm version of stockfish.js to download
        ANTHROPIC_API_KEY: Optional key that enables Claude explanations
        COACH_MODEL: Claude model used by the coach
        COACH_EFFORT: Effort level for the coach (low keeps tips fast)
    """

    APP_NAME: str = "Treinador de Xadrez"
    ENV: str = "development"
    LOG_LEVEL: str = "INFO"

    ENGINE_DIR: Path = PROJECT_ROOT / ".engine"
    ENGINE_AUTO_DOWNLOAD: bool = True
    STOCKFISH_VERSION: str = "18.0.8"

    ANTHROPIC_API_KEY: str = ""
    COACH_MODEL: str = "claude-opus-5-5"
    COACH_EFFORT: str = "low"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


# Global settings instance
settings = Settings()
