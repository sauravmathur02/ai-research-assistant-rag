import io
import sqlite3
from types import SimpleNamespace
import pytest

from src import llm, sql_agent, sql_store


class FakeBinaryFile(io.BytesIO):
    def __init__(self, name: str, data: bytes):
        super().__init__(data)
        self.name = name
        self.size = len(data)


@pytest.fixture
def isolated_sqlite(tmp_path, monkeypatch):
    db_path = tmp_path / "assistant_test.db"
    monkeypatch.setenv("SQLITE_DB_PATH", str(db_path))
    sql_store.init_db()
    return db_path


def test_sqlite_sessions_messages_and_analytics(isolated_sqlite):
    sess = sql_store.create_session("New Research Session")
    assert sess["id"]

    msg_id = sql_store.save_chat_turn(
        session_id=sess["id"],
        question="What is RAG?",
        answer="RAG grounds LLMs [Source: doc.txt (Chunk 0)].",
        standalone_query="What is RAG?",
        sources=[{"source": "doc.txt", "chunk_index": 0, "content": "RAG...", "similarity": 90}],
        stats={"comparison_mode": False},
        agent_trace=[
            {"agent": "Planner", "status": "completed", "latency_ms": 5.0, "summary": "Intent=rag"},
            {"agent": "RAG Retriever", "status": "completed", "latency_ms": 20.0, "summary": "1 chunk"},
        ],
        plan_steps=["Plan", "Retrieve", "Synthesize"],
        retrieval_time=0.05,
        generation_time=0.5,
    )
    assert msg_id > 0

    sessions = sql_store.list_sessions()
    assert len(sessions) == 1
    assert sessions[0]["title"] == "What is RAG?"
    assert sessions[0]["message_count"] == 1

    msgs = sql_store.get_session_messages(sess["id"])
    assert len(msgs) == 1
    assert len(msgs[0]["agent_trace"]) == 2

    summary = sql_store.get_analytics_summary()
    assert summary["total_queries"] == 1
    assert summary["total_sessions"] == 1
    assert {a["agent"] for a in summary["agent_breakdown"]} == {"Planner", "RAG Retriever"}


def test_csv_and_sqlite_upload_and_read_only_validation(isolated_sqlite, tmp_path):
    csv_bytes = b"model,accuracy,latency_ms\nMiniLM,0.88,12\nBGE,0.92,35\n"
    res = sql_agent.ingest_structured_file(FakeBinaryFile("benchmarks.csv", csv_bytes))
    assert res["total_rows"] == 2
    assert res["tables"][0]["table_name"] == "ds_benchmarks"

    # Also test .sqlite binary ingestion
    src_db = tmp_path / "external.sqlite"
    with sqlite3.connect(src_db) as conn:
        conn.execute("CREATE TABLE papers (title TEXT, year INTEGER)")
        conn.execute("INSERT INTO papers VALUES ('Attention Is All You Need', 2017)")
        conn.commit()
    sqlite_res = sql_agent.ingest_structured_file(FakeBinaryFile("papers.sqlite", src_db.read_bytes()))
    assert sqlite_res["total_rows"] == 1

    # Read-only query succeeds
    q_res = sql_agent.execute_read_only_sql("SELECT model, accuracy FROM ds_benchmarks ORDER BY accuracy DESC")
    assert q_res["error"] is None
    assert q_res["row_count"] == 2
    assert q_res["rows"][0][0] == "BGE"

    # Mutating / comment / multi-statement queries are rejected
    for bad_sql in [
        "DROP TABLE ds_benchmarks",
        "DELETE FROM ds_benchmarks",
        "SELECT * FROM ds_benchmarks; DROP TABLE documents",
        "SELECT * FROM ds_benchmarks -- comment",
        "PRAGMA table_info(ds_benchmarks)",
    ]:
        bad_res = sql_agent.execute_read_only_sql(bad_sql)
        assert bad_res["error"] is not None


def test_text_to_sql_offline_and_llm_self_correction(isolated_sqlite, monkeypatch):
    csv_bytes = b"topic,score\nrag,95\nsql,90\n"
    sql_agent.ingest_structured_file(FakeBinaryFile("metrics.csv", csv_bytes))

    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    offline_res = sql_agent.run_text_to_sql("Show rows from metrics")
    assert offline_res["error"] is None
    assert offline_res["mode"] == "heuristic"
    assert offline_res["row_count"] == 2

    # Mock LLM self-correction: first invalid column, second valid SQL
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    responses = iter(
        [
            SimpleNamespace(text="SELECT wrong_col FROM ds_metrics"),
            SimpleNamespace(text="SELECT topic, score FROM ds_metrics ORDER BY score DESC"),
        ]
    )
    monkeypatch.setattr(llm.model, "generate_content", lambda p: next(responses))
    llm_res = sql_agent.run_text_to_sql("List topics ordered by score")
    assert llm_res["error"] is None
    assert llm_res["mode"] == "llm"
    assert llm_res["rows"][0] == ["rag", 95]
