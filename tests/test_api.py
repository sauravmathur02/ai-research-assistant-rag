from types import SimpleNamespace
from fastapi.testclient import TestClient
from google.api_core.exceptions import ResourceExhausted
import pytest

import api
from src import llm, sql_store


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("CHROMA_DB_PATH", str(tmp_path / "api_chroma"))
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "api_test_docs")
    monkeypatch.setenv("SQLITE_DB_PATH", str(tmp_path / "api_assistant.db"))
    sql_store.init_db()
    monkeypatch.setattr("src.ingest.create_embeddings", lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks])
    monkeypatch.setattr("src.rag.create_embeddings", lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks])
    monkeypatch.setattr("src.search.create_embeddings", lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks])
    return TestClient(api.app)


def test_health_and_empty_documents(client, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["db_status"] == "ready"
    assert body["llm_configured"] is False
    assert body["documents_count"] == 0
    assert body["datasets_count"] == 0

    docs_res = client.get("/api/documents")
    assert docs_res.status_code == 200
    assert docs_res.json()["documents"] == []
    assert docs_res.json()["datasets"] == []


def test_preview_upload_search_and_datasets_lifecycle(client):
    preview_res = client.post(
        "/api/documents/preview",
        files=[
            ("files", ("notes.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("metrics.csv", b"name,val\na,1\nb,2\n", "text/csv")),
            ("files", ("bad.exe", b"binary", "application/octet-stream")),
            ("files", ("blank.txt", b"   ", "text/plain")),
        ],
    )
    assert preview_res.status_code == 200
    previews = {p["name"]: p for p in preview_res.json()["previews"]}
    assert previews["notes.txt"]["error"] is None
    assert previews["metrics.csv"]["kind"] == "dataset"
    assert previews["bad.exe"]["error"] is not None
    assert previews["blank.txt"]["error"] is not None

    upload_res = client.post(
        "/api/documents/upload",
        files=[
            ("files", ("notes.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("dup.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("metrics.csv", b"name,val\na,1\nb,2\n", "text/csv")),
        ],
    )
    assert upload_res.status_code == 200
    payload = upload_res.json()
    assert payload["total_indexed"] == 1
    assert payload["total_rows"] == 2
    assert payload["chunks_count"] == 1
    assert payload["datasets_count"] == 1
    statuses = {r["name"]: r["status"] for r in payload["results"]}
    assert statuses == {"notes.txt": "indexed", "dup.txt": "duplicate", "metrics.csv": "indexed"}

    # Direct Knowledge-Base Search endpoint
    search_res = client.post(
        "/api/search",
        json={"query": "vector retrieval", "mode": "keyword", "top_k": 5},
    )
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 1

    # Direct SQL endpoint
    sql_res = client.post("/api/sql", json={"sql": "SELECT name, val FROM ds_metrics ORDER BY val DESC"})
    assert sql_res.status_code == 200
    assert sql_res.json()["row_count"] == 2
    assert sql_res.json()["rows"][0] == ["b", 2]

    # Delete dataset & document
    assert client.delete("/api/datasets/ds_metrics").status_code == 200
    assert client.delete("/api/documents/notes.txt").status_code == 200
    assert client.delete("/api/documents/notes.txt").status_code == 404


def test_sessions_multi_agent_query_and_errors(client, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    client.post(
        "/api/documents/upload",
        files=[
            ("files", ("doc_a.txt", b"Python uses dynamic typing.", "text/plain")),
            ("files", ("doc_b.txt", b"Rust uses static typing and ownership.", "text/plain")),
        ],
    )

    sess_res = client.post("/api/sessions", json={"title": "Typing Study"})
    assert sess_res.status_code == 200
    session_id = sess_res.json()["session"]["id"]

    monkeypatch.setattr(
        llm.model,
        "generate_content",
        lambda p: SimpleNamespace(
            text="| Lang | Typing |\n|---|---|\n| Python | Dynamic [Source: doc_a.txt (Chunk 0)] |\n| Rust | Static [Source: doc_b.txt (Chunk 0)] |"
        ),
    )

    res = client.post(
        "/api/query",
        json={
            "question": "Summarize typing systems",
            "chat_history": [],
            "force_comparison": True,
            "use_multi_agent": True,
            "session_id": session_id,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["stats"]["comparison_mode"] is True
    assert data["stats"]["docs_involved_count"] == 2
    assert len(data["agent_trace"]) >= 3
    assert data["message_id"] is not None

    # Verify persisted session messages and analytics history
    sess_detail = client.get(f"/api/sessions/{session_id}")
    assert sess_detail.status_code == 200
    assert len(sess_detail.json()["messages"]) == 1

    hist = client.get("/api/analytics/history")
    assert hist.status_code == 200
    assert hist.json()["total_queries"] == 1

    # Blank question validation error
    assert client.post("/api/query", json={"question": "   "}).status_code == 422

    # ResourceExhausted maps to HTTP 429
    def raise_quota(*args, **kwargs):
        raise ResourceExhausted("quota")

    monkeypatch.setattr(api, "run_multi_agent_query", raise_quota)
    quota_res = client.post("/api/query", json={"question": "What is Rust?", "use_multi_agent": True})
    assert quota_res.status_code == 429

    assert client.delete("/api/documents").status_code == 200


def test_spa_and_missing_api_routes(client):
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert "AI Research Assistant" in root_res.text

    assert client.get("/api/does-not-exist").status_code == 404
