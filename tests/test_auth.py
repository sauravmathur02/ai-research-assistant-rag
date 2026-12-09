from datetime import timedelta

from sqlalchemy import func, select

from src.db import session_scope
from src.models import Document, User, utc_now
from tests.conftest import guest_headers


def _register(client, email="ada@example.com", password="correct-horse-1", headers=None):
    return client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "display_name": "Ada"},
        headers=headers or {},
    )


def test_guest_session_and_me(client):
    res = client.post("/api/auth/guest", json={})
    assert res.status_code == 200
    body = res.json()
    assert body["user"]["is_guest"] is True
    assert body["user"]["expires_at"] is not None
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["quota"]["daily_queries_used"] == 0


def test_protected_routes_require_valid_token(client):
    assert client.get("/api/documents").status_code == 401
    assert client.get("/api/documents", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401
    res = client.get("/api/documents", headers={"Authorization": "Basic abc"})
    assert res.status_code == 401


def test_register_login_and_wrong_password(client):
    assert _register(client).status_code == 200
    assert _register(client).status_code == 409
    assert client.post("/api/auth/login", json={"email": "ADA@example.com", "password": "correct-horse-1"}).status_code == 200
    bad = client.post("/api/auth/login", json={"email": "ada@example.com", "password": "nope-nope"})
    assert bad.status_code == 401
    unknown = client.post("/api/auth/login", json={"email": "who@example.com", "password": "whatever1"})
    assert unknown.status_code == 401
    assert _register(client, email="short@example.com", password="short").status_code == 422


def test_refresh_rotation_and_reuse_detection(client):
    tokens = _register(client).json()
    first = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert first.status_code == 200
    rotated = first.json()["refresh_token"]
    assert rotated != tokens["refresh_token"]

    # Replaying the old token revokes the whole family, including the rotated token.
    replay = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert replay.status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": rotated}).status_code == 401


def test_logout_revokes_refresh_token(client):
    tokens = _register(client).json()
    assert client.post("/api/auth/logout", json={"refresh_token": tokens["refresh_token"]}).status_code == 200
    assert client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code == 401


def test_guest_upgrade_keeps_workspace(client):
    headers = guest_headers(client)
    client.post(
        "/api/documents/upload", files=[("files", ("notes.txt", b"Guest research notes.", "text/plain"))], headers=headers
    )
    upgraded = _register(client, email="guest@example.com", headers=headers)
    assert upgraded.status_code == 200
    assert upgraded.json()["user"]["is_guest"] is False
    new_headers = {"Authorization": f"Bearer {upgraded.json()['access_token']}"}
    docs = client.get("/api/documents", headers=new_headers).json()
    assert [d["name"] for d in docs["documents"]] == ["notes.txt"]


def test_delete_account_cascades(client):
    headers = guest_headers(client)
    client.post("/api/documents/upload", files=[("files", ("a.txt", b"alpha beta", "text/plain"))], headers=headers)
    assert client.delete("/api/auth/me", headers=headers).status_code == 200
    with session_scope() as s:
        assert s.scalar(select(func.count()).select_from(Document)) == 0
    assert client.get("/api/documents", headers=headers).status_code == 401


def test_expired_guest_is_rejected_and_cleaned_up(client):
    headers = guest_headers(client)
    with session_scope() as s:
        for user in s.scalars(select(User)).all():
            user.expires_at = utc_now() - timedelta(minutes=1)
    assert client.get("/api/documents", headers=headers).status_code == 401

    from src.workspace import run_maintenance

    assert run_maintenance()["expired_guests"] == 1
