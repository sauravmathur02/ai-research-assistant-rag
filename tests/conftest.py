"""Test harness: real Postgres (pgvector) database, fake LLM, deterministic hashing embeddings."""

import hashlib
import io
import os
import re

os.environ.setdefault("DATABASE_URL", os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://ara:ara@localhost:5433/ara_test"))
os.environ["ENVIRONMENT"] = "test"
os.environ["LLM_PROVIDER"] = "fake"
os.environ["FAKE_LLM_LATENCY_MS"] = "0"
os.environ["GEMINI_API_KEY"] = ""
os.environ["JWT_SECRET"] = "test-secret-test-secret-test-secret-1234"
os.environ["TURNSTILE_SECRET"] = ""
os.environ["SENTRY_DSN"] = ""
os.environ["LANGFUSE_PUBLIC_KEY"] = ""

import numpy as np  # noqa: E402
import pytest  # noqa: E402
from sqlalchemy import text  # noqa: E402

from src import embedding  # noqa: E402
from src.config import get_settings  # noqa: E402
from src.db import get_engine, session_scope  # noqa: E402
from src.models import Base, User  # noqa: E402


class HashingEmbedder:
    """Bag-of-words hashing into 384 dims: fast, deterministic, and similarity-preserving."""

    def encode(self, texts, batch_size=32, normalize_embeddings=True):
        out = np.zeros((len(texts), 384), dtype=np.float32)
        for i, t in enumerate(texts):
            for tok in re.findall(r"\w+", t.lower()):
                out[i, int(hashlib.md5(tok.encode()).hexdigest(), 16) % 384] += 1.0
            norm = np.linalg.norm(out[i])
            out[i] = out[i] / norm if norm else out[i]
            if not norm:
                out[i, 0] = 1.0
        return out


class NamedBytesIO(io.BytesIO):
    def __init__(self, data: bytes, name: str):
        super().__init__(data)
        self.name = name
        self.size = len(data)


@pytest.fixture(scope="session", autouse=True)
def _database():
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config("alembic.ini"), "head")
    yield
    get_engine().dispose()


@pytest.fixture(autouse=True)
def _clean_state(monkeypatch):
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    monkeypatch.setattr(embedding, "_model", HashingEmbedder())
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def make_user(is_guest: bool = False) -> str:
    with session_scope() as s:
        user = User(is_guest=is_guest, display_name="Test")
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def user_id() -> str:
    return make_user()


@pytest.fixture
def other_user_id() -> str:
    return make_user()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    import api

    with TestClient(api.app) as c:
        yield c


def guest_headers(client) -> dict:
    res = client.post("/api/auth/guest", json={})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
def auth_headers(client) -> dict:
    return guest_headers(client)
