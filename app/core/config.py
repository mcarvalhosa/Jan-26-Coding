"""
Application configuration using pydantic-settings.

This module loads environment variables and provides type-safe configuration
access throughout the application.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Application settings loaded from environment variables.
    
    Attributes:
        APP_NAME: Name of the application
        ENV: Environment (e.g., 'development', 'production')
        LOG_LEVEL: Logging level (e.g., 'INFO', 'DEBUG', 'WARNING')
    """
    
    APP_NAME: str = "FastAPI Application"
    ENV: str = "development"
    LOG_LEVEL: str = "INFO"
    
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
    )


# Global settings instance
settings = Settings()

