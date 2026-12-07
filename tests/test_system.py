import pytest

from src.config import Settings, get_settings
from src.quotas import MINUTE, QuotaExceeded, current, hit


def test_health_ready_and_security_headers(client):
    res = client.get("/api/health")
    assert res.status_code == 200 and res.json()["status"] == "ok"
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert len(res.headers["X-Request-ID"]) >= 8
    assert client.get("/api/health", headers={"X-Request-ID": "abc123"}).headers["X-Request-ID"] == "abc123"
    ready = client.get("/api/ready")
    assert ready.status_code == 200 and ready.json()["database"] is True


def test_metrics_endpoint_and_token(client, monkeypatch):
    client.get("/api/health")
    body = client.get("/metrics").text
    assert 'ara_http_requests_total{method="GET",route="/api/health",status="200"}' in body
    monkeypatch.setenv("METRICS_TOKEN", "s3cret")
    get_settings.cache_clear()
    from fastapi.testclient import TestClient

    import api
    from src.api.app import create_app

    with TestClient(create_app()) as c:
        assert c.get("/metrics").status_code == 401
        assert c.get("/metrics", headers={"Authorization": "Bearer s3cret"}).status_code == 200
    assert api.app is not None


def test_unknown_api_route_is_404_and_root_serves_something(client):
    assert client.get("/api/does-not-exist").status_code == 404
    assert client.get("/").status_code == 200


def test_cors_preflight(client):
    res = client.options(
        "/api/documents",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert res.headers["access-control-allow-origin"] == "http://localhost:5173"
    evil = client.options("/api/documents", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in evil.headers


def test_quota_counter_rolls_back_rejected_hits():
    assert hit("k", MINUTE, 2, "t") == 1
    assert hit("k", MINUTE, 2, "t") == 2
    with pytest.raises(QuotaExceeded) as exc:
        hit("k", MINUTE, 2, "t")
    assert exc.value.retry_after > 0
    assert current("k", MINUTE) == 2


def test_production_settings_require_strong_secret():
    with pytest.raises(RuntimeError):
        Settings(environment="production", jwt_secret="dev-only-change-me-dev-only-change-me").validate_for_production()
    Settings(environment="production", jwt_secret="x" * 40).validate_for_production()
    assert Settings(database_url="postgres://u:p@h/db").database_url.startswith("postgresql+psycopg://")
