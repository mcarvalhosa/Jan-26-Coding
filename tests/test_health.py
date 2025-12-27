"""
Tests for health check endpoints.

This module contains pytest tests for the health check API endpoints
using FastAPI's TestClient for integration testing.
"""

from fastapi.testclient import TestClient

from app.main import app

# Create test client instance
client = TestClient(app)


def test_health_endpoint() -> None:
    """
    Test the /api/health endpoint.
    
    Verifies that the health check endpoint returns the expected
    status response with HTTP 200 status code.
    """
    response = client.get("/api/health")
    
    # Assert successful response
    assert response.status_code == 200
    
    # Assert response body
    assert response.json() == {"status": "ok"}

