from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import uuid


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_db_path() -> Path:
    raw = os.environ.get("SQLITE_DB_PATH", "./data/assistant.db")
    return Path(raw)


@contextmanager
def get_connection(readonly: bool = False):
    db_path = get_db_path()
    if readonly:
        if not db_path.exists():
            init_db()
        uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=10.0)
    else:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(db_path), timeout=10.0)
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        if not readonly:
            conn.commit()
    except Exception:
        if not readonly:
            conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create SQLite persistence tables if they do not exist."""
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_name TEXT UNIQUE NOT NULL,
                file_type TEXT NOT NULL,
                content_hash TEXT,
                chunk_count INTEGER NOT NULL DEFAULT 0,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                uploaded_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS datasets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_name TEXT NOT NULL,
                table_name TEXT UNIQUE NOT NULL,
                row_count INTEGER NOT NULL DEFAULT 0,
                columns_json TEXT NOT NULL,
                uploaded_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                standalone_query TEXT,
                sources_json TEXT NOT NULL,
                stats_json TEXT NOT NULL,
                agent_trace_json TEXT NOT NULL,
                plan_steps_json TEXT NOT NULL,
                sql_result_json TEXT,
                web_results_json TEXT,
                retrieval_time REAL NOT NULL DEFAULT 0.0,
                generation_time REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS agent_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_id INTEGER NOT NULL,
                agent_name TEXT NOT NULL,
                step_order INTEGER NOT NULL,
                status TEXT NOT NULL,
                latency_ms REAL NOT NULL DEFAULT 0.0,
                summary TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
            );
            """
        )


def upsert_document(
    source_name: str,
    file_type: str,
    content_hash: str | None,
    chunk_count: int,
    size_bytes: int = 0,
) -> None:
    init_db()
    now = _utc_now()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO documents (source_name, file_type, content_hash, chunk_count, size_bytes, uploaded_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(source_name) DO UPDATE SET
                file_type = excluded.file_type,
                content_hash = excluded.content_hash,
                chunk_count = excluded.chunk_count,
                size_bytes = excluded.size_bytes,
                uploaded_at = excluded.uploaded_at
            """,
            (source_name, file_type, content_hash, chunk_count, size_bytes, now),
        )


def remove_document_record(source_name: str) -> None:
    init_db()
    with get_connection() as conn:
        conn.execute("DELETE FROM documents WHERE source_name = ?", (source_name,))


def reconcile_chroma_documents(chunk_counts: dict[str, int]) -> None:
    """Keep the SQLite documents registry aligned with ChromaDB."""
    init_db()
    now = _utc_now()
    with get_connection() as conn:
        existing_rows = conn.execute("SELECT source_name FROM documents").fetchall()
        existing = {row["source_name"] for row in existing_rows}

        for name in existing - set(chunk_counts.keys()):
            conn.execute("DELETE FROM documents WHERE source_name = ?", (name,))

        for name, count in chunk_counts.items():
            ext = Path(name).suffix.lstrip(".").lower() or "txt"
            if name in existing:
                conn.execute(
                    "UPDATE documents SET chunk_count = ? WHERE source_name = ?",
                    (count, name),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO documents (source_name, file_type, content_hash, chunk_count, size_bytes, uploaded_at)
                    VALUES (?, ?, NULL, ?, 0, ?)
                    """,
                    (name, ext, count, now),
                )


def list_document_records() -> list[dict]:
    init_db()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT source_name, file_type, chunk_count, size_bytes, uploaded_at FROM documents ORDER BY source_name"
        ).fetchall()
    return [dict(r) for r in rows]


def register_dataset(source_name: str, table_name: str, row_count: int, columns: list[dict]) -> None:
    init_db()
    now = _utc_now()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO datasets (source_name, table_name, row_count, columns_json, uploaded_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(table_name) DO UPDATE SET
                source_name = excluded.source_name,
                row_count = excluded.row_count,
                columns_json = excluded.columns_json,
                uploaded_at = excluded.uploaded_at
            """,
            (source_name, table_name, row_count, json.dumps(columns), now),
        )


def list_datasets() -> list[dict]:
    init_db()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT source_name, table_name, row_count, columns_json, uploaded_at FROM datasets ORDER BY uploaded_at DESC"
        ).fetchall()
    datasets = []
    for r in rows:
        datasets.append(
            {
                "source_name": r["source_name"],
                "table_name": r["table_name"],
                "row_count": r["row_count"],
                "columns": json.loads(r["columns_json"] or "[]"),
                "uploaded_at": r["uploaded_at"],
            }
        )
    return datasets


def delete_dataset(table_name: str) -> bool:
    init_db()
    if not re.fullmatch(r"ds_[a-z0-9_]+", table_name):
        return False
    with get_connection() as conn:
        row = conn.execute("SELECT table_name FROM datasets WHERE table_name = ?", (table_name,)).fetchone()
        if not row:
            return False
        conn.execute(f'DROP TABLE IF EXISTS "{table_name}"')
        conn.execute("DELETE FROM datasets WHERE table_name = ?", (table_name,))
    return True


def clear_all_records() -> None:
    init_db()
    with get_connection() as conn:
        rows = conn.execute("SELECT table_name FROM datasets").fetchall()
        for r in rows:
            tname = r["table_name"]
            if re.fullmatch(r"ds_[a-z0-9_]+", tname):
                conn.execute(f'DROP TABLE IF EXISTS "{tname}"')
        conn.execute("DELETE FROM documents")
        conn.execute("DELETE FROM datasets")
        conn.execute("DELETE FROM sessions")


def create_session(title: str = "New Research Session", session_id: str | None = None) -> dict:
    init_db()
    sid = session_id or uuid.uuid4().hex[:12]
    now = _utc_now()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO sessions (id, title, created_at, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO NOTHING
            """,
            (sid, title, now, now),
        )
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    return dict(row)


def list_sessions() -> list[dict]:
    init_db()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.title, s.created_at, s.updated_at, COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            GROUP BY s.id
            ORDER BY s.updated_at DESC
            """
        ).fetchall()
    return [dict(r) for r in rows]


def get_session(session_id: str) -> dict | None:
    init_db()
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return dict(row) if row else None


def delete_session(session_id: str) -> bool:
    init_db()
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
        return cur.rowcount > 0


def get_session_messages(session_id: str) -> list[dict]:
    init_db()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC",
            (session_id,),
        ).fetchall()
    messages = []
    for r in rows:
        messages.append(
            {
                "id": r["id"],
                "session_id": r["session_id"],
                "question": r["question"],
                "answer": r["answer"],
                "standalone_query": r["standalone_query"],
                "sources": json.loads(r["sources_json"] or "[]"),
                "stats": json.loads(r["stats_json"] or "{}"),
                "agent_trace": json.loads(r["agent_trace_json"] or "[]"),
                "plan_steps": json.loads(r["plan_steps_json"] or "[]"),
                "sql_result": json.loads(r["sql_result_json"]) if r["sql_result_json"] else None,
                "web_results": json.loads(r["web_results_json"]) if r["web_results_json"] else [],
                "retrieval_time": r["retrieval_time"],
                "generation_time": r["generation_time"],
                "total_response_time": r["retrieval_time"] + r["generation_time"],
                "created_at": r["created_at"],
            }
        )
    return messages


def save_chat_turn(
    session_id: str,
    question: str,
    answer: str,
    standalone_query: str | None = None,
    sources: list[dict] | None = None,
    stats: dict | None = None,
    agent_trace: list[dict] | None = None,
    plan_steps: list[str] | None = None,
    sql_result: dict | None = None,
    web_results: list[dict] | None = None,
    retrieval_time: float = 0.0,
    generation_time: float = 0.0,
) -> int:
    init_db()
    now = _utc_now()
    trace = agent_trace or []
    with get_connection() as conn:
        sess = conn.execute("SELECT title FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not sess:
            title = question.strip()[:48] or "New Research Session"
            conn.execute(
                "INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (session_id, title, now, now),
            )
        else:
            new_title = sess["title"]
            if new_title == "New Research Session" and question.strip():
                new_title = question.strip()[:48]
            conn.execute(
                "UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?",
                (new_title, now, session_id),
            )

        cur = conn.execute(
            """
            INSERT INTO messages (
                session_id, question, answer, standalone_query,
                sources_json, stats_json, agent_trace_json, plan_steps_json,
                sql_result_json, web_results_json, retrieval_time, generation_time, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                question,
                answer,
                standalone_query,
                json.dumps(sources or []),
                json.dumps(stats or {}),
                json.dumps(trace),
                json.dumps(plan_steps or []),
                json.dumps(sql_result) if sql_result else None,
                json.dumps(web_results) if web_results else None,
                float(retrieval_time),
                float(generation_time),
                now,
            ),
        )
        message_id = int(cur.lastrowid)

        for idx, step in enumerate(trace, start=1):
            conn.execute(
                """
                INSERT INTO agent_runs (message_id, agent_name, step_order, status, latency_ms, summary, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    message_id,
                    str(step.get("agent", "unknown")),
                    idx,
                    str(step.get("status", "completed")),
                    float(step.get("latency_ms", 0.0)),
                    str(step.get("summary", "")),
                    now,
                ),
            )
    return message_id


def get_analytics_summary() -> dict:
    init_db()
    with get_connection() as conn:
        agg = conn.execute(
            """
            SELECT
                COUNT(*) AS total_queries,
                COALESCE(AVG(retrieval_time), 0.0) AS avg_retrieval_time,
                COALESCE(AVG(generation_time), 0.0) AS avg_generation_time,
                COALESCE(AVG(retrieval_time + generation_time), 0.0) AS avg_total_latency
            FROM messages
            """
        ).fetchone()
        sessions_count = conn.execute("SELECT COUNT(*) AS cnt FROM sessions").fetchone()["cnt"]
        datasets_count = conn.execute("SELECT COUNT(*) AS cnt FROM datasets").fetchone()["cnt"]
        agent_rows = conn.execute(
            """
            SELECT agent_name, COUNT(*) AS runs, COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms
            FROM agent_runs
            GROUP BY agent_name
            ORDER BY runs DESC
            """
        ).fetchall()
        recent_rows = conn.execute(
            """
            SELECT id, session_id, question, retrieval_time, generation_time, created_at
            FROM messages
            ORDER BY id DESC
            LIMIT 8
            """
        ).fetchall()

    return {
        "total_queries": int(agg["total_queries"]),
        "total_sessions": int(sessions_count),
        "total_datasets": int(datasets_count),
        "avg_retrieval_time": round(float(agg["avg_retrieval_time"]), 3),
        "avg_generation_time": round(float(agg["avg_generation_time"]), 3),
        "avg_total_latency": round(float(agg["avg_total_latency"]), 3),
        "agent_breakdown": [
            {
                "agent": r["agent_name"],
                "runs": int(r["runs"]),
                "avg_latency_ms": round(float(r["avg_latency_ms"]), 1),
            }
            for r in agent_rows
        ],
        "recent_queries": [dict(r) for r in recent_rows],
    }
