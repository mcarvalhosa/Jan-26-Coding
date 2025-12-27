# FastAPI Application

A FastAPI-first project scaffold with structured organization, configuration management, and testing setup.

## Project Structure

```
.
├── app/
│   ├── __init__.py
│   ├── main.py              # FastAPI application entry point
│   ├── api/
│   │   ├── __init__.py
│   │   └── health.py        # Health check API routes
│   ├── core/
│   │   ├── __init__.py
│   │   ├── config.py        # Application configuration (pydantic-settings)
│   │   └── logging.py       # Logging setup and utilities
│   └── services/
│       └── __init__.py      # Business logic services
├── tests/
│   ├── __init__.py
│   └── test_health.py       # Pytest tests for health endpoints
├── .env.example             # Example environment variables
├── .gitignore              # Git ignore rules
└── README.md               # This file
```

## How to Run Locally

### Prerequisites

- Python 3.8 or higher
- pip (Python package manager)

### Setup

1. **Clone or navigate to the project directory**

2. **Create a virtual environment** (recommended):
   ```bash
   python -m venv .venv
   ```

3. **Activate the virtual environment**:
   - On Windows:
     ```bash
     .venv\Scripts\activate
     ```
   - On macOS/Linux:
     ```bash
     source .venv/bin/activate
     ```

4. **Install dependencies**:
   ```bash
   pip install fastapi uvicorn[standard] pydantic-settings pytest httpx
   ```

5. **Set up environment variables**:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your configuration values (optional, defaults are provided).

### Running the Application

**Development server with auto-reload**:
```bash
uvicorn app.main:app --reload
```

**Production server**:
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

The API will be available at:
- API: http://localhost:8000
- Interactive API docs (Swagger): http://localhost:8000/docs
- Alternative API docs (ReDoc): http://localhost:8000/redoc

### Running Tests

```bash
pytest
```

For verbose output:
```bash
pytest -v
```

## Next Steps

1. **Add more API routes**: Create new routers in `app/api/` and include them in `app/main.py`
2. **Implement services**: Add business logic in `app/services/`
3. **Database integration**: Add database models and connection setup
4. **Authentication**: Implement JWT or OAuth2 authentication
5. **API versioning**: Add version prefixes to routes (e.g., `/api/v1/`)
6. **Middleware**: Add CORS, rate limiting, or custom middleware
7. **Error handling**: Create custom exception handlers
8. **Docker**: Add Dockerfile and docker-compose.yml for containerization
9. **CI/CD**: Set up GitHub Actions or similar for automated testing and deployment
10. **Documentation**: Expand API documentation with detailed descriptions and examples

## Configuration

The application uses `pydantic-settings` for configuration management. Environment variables can be set in:
- `.env` file (loaded automatically)
- System environment variables
- Command line

See `.env.example` for available configuration options.

