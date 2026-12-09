import io
import time

from pypdf import PdfWriter
import pytest

from src import llm
from src.chunker import chunk_segments
from src.document_loader import extract_segments
from src.quotas import Window, hit_sliding
from src.sql_agent import validate_read_only_sql
from src.vector_store import hybrid_search_rrf
from tests.conftest import NamedBytesIO


def test_structure_aware_chunking_preserves_sections_and_tables():
    md = "# Overview\n\nFirst paragraph explains vector indexing.\n\n| Model | Latency |\n|---|---|\n| MiniLM | 61ms |\n\n# Security\n\nRead-only mode."
    segs = extract_segments(NamedBytesIO(md.encode("utf-8"), "arch.txt"))
    chunks = chunk_segments(segs)
    assert any(c["section"] == "Overview" for c in chunks)
    assert any(c["section"] == "Security" for c in chunks)
    table_chunks = [c for c in chunks if "| Model | Latency |" in c["content"]]
    assert table_chunks and "| MiniLM | 61ms |" in table_chunks[0]["content"]


def test_async_upload_job_lifecycle_and_chunk_inspection(client, auth_headers):
    res = client.post(
        "/api/documents/upload/async",
        files=[("files", ("guide.txt", b"# Intro\n\nPgvector stores vectors inside Postgres.", "text/plain"))],
        headers=auth_headers,
    )
    assert res.status_code == 202
    job_id = res.json()["jobs"][0]["id"]

    job = None
    for _ in range(40):
        poll = client.get(f"/api/documents/jobs/{job_id}", headers=auth_headers)
        assert poll.status_code == 200
        job = poll.json()["job"]
        if job["status"] in {"ready", "duplicate", "failed"}:
            break
        time.sleep(0.05)

    assert job is not None and job["status"] == "ready" and job["chunks"] >= 1
    jobs_list = client.get("/api/documents/jobs", headers=auth_headers).json()["jobs"]
    assert any(j["id"] == job_id for j in jobs_list)

    chunks_res = client.get("/api/documents/guide.txt/chunks", headers=auth_headers)
    assert chunks_res.status_code == 200
    chunks = chunks_res.json()["chunks"]
    assert len(chunks) >= 1 and chunks[0]["section"] == "Intro"


def test_hybrid_rrf_surfaces_exact_keyword_hits(user_id):
    from src.ingest import ingest_document_with_status
    from src.rag import create_embeddings

    ingest_document_with_status(user_id, NamedBytesIO(b"General overview of neural networks.", "a.txt"))
    ingest_document_with_status(user_id, NamedBytesIO(b"The secret operator token is <=>.", "b.txt"))
    emb = create_embeddings(["cosine operator"])[0]
    hits = hybrid_search_rrf(user_id, emb, ["operator", "secret"], k=5)
    assert any(h["source"] == "b.txt" for h in hits)


def test_sliding_window_rate_limit():
    w = Window(60)
    assert hit_sliding("sw:u1", w, 2, "rate_limit") == 1
    assert hit_sliding("sw:u1", w, 2, "rate_limit") == 2
    from src.quotas import QuotaExceeded

    with pytest.raises(QuotaExceeded):
        hit_sliding("sw:u1", w, 2, "rate_limit")


def test_circuit_breaker_trips_and_resets(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-abc")
    from src.config import get_settings

    get_settings.cache_clear()
    llm.reset_circuit_breaker()

    def failing(*_args, **_kwargs):
        raise RuntimeError("upstream 500")

    monkeypatch.setattr(
        llm, "_gemini_client", lambda _k: type("C", (), {"models": type("M", (), {"generate_content": failing})()})()
    )
    for _ in range(4):
        with pytest.raises(llm.LLMUnavailableError):
            llm.generate_text("hello", use_cache=False)

    with pytest.raises(llm.LLMUnavailableError, match="circuit breaker"):
        llm.generate_text("hello", use_cache=False)
    llm.reset_circuit_breaker()


def test_sql_ast_validator_allows_string_literals_and_blocks_injections():
    ok = validate_read_only_sql("SELECT * FROM ds_m WHERE note = 'drop-in; -- ok'")
    assert "LIMIT 100" in ok

    for bad in (
        "SELECT load_extension('evil')",
        "WITH c AS (SELECT 1) DELETE FROM ds_m",
        "SELECT 'unterminated",
        "SELECT randomblob(999)",
    ):
        with pytest.raises(ValueError):
            validate_read_only_sql(bad)


def test_health_live_ready_and_feedback_reason_analytics(client, auth_headers):
    live = client.get("/health/live")
    assert live.status_code == 200 and live.json()["status"] == "ok"
    ready = client.get("/health/ready")
    assert ready.status_code == 200 and ready.json()["vector_store"] is True

    client.post(
        "/api/documents/upload",
        files=[("files", ("rag.txt", b"Hybrid retrieval uses pgvector.", "text/plain"))],
        headers=auth_headers,
    )
    q = client.post("/api/query", json={"question": "What uses pgvector?", "session_id": None}, headers=auth_headers)
    assert q.status_code == 200
    stats = q.json()["stats"]
    assert "stage_timings_ms" in stats and "input_tokens" in stats and "estimated_cost_usd" in stats

    sess = client.post("/api/sessions", json={"title": "Test"}, headers=auth_headers).json()["session"]["id"]
    q2 = client.post("/api/query", json={"question": "What uses pgvector?", "session_id": sess}, headers=auth_headers).json()
    fb = client.post(
        f"/api/messages/{q2['message_id']}/feedback",
        json={"value": -1, "reason": "Wrong citation"},
        headers=auth_headers,
    )
    assert fb.status_code == 200 and fb.json()["reason"] == "Wrong citation"

    analytics = client.get("/api/analytics/history", headers=auth_headers).json()
    assert analytics["total_queries"] == 1
    assert analytics["p50_latency_ms"] >= 0 and analytics["p95_latency_ms"] >= 0
    assert analytics["total_input_tokens"] > 0
    assert analytics["feedback_reasons"] == [{"reason": "Wrong citation", "count": 1}]


def test_pdf_blank_page_ignored():
    buf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.write(buf)
    assert extract_segments(NamedBytesIO(buf.getvalue(), "blank.pdf")) == []
