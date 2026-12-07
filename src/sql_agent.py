import logging
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import pandas as pd

from src.llm import generate_content_with_retry, is_api_configured
from src.sql_store import (
    get_connection,
    init_db,
    list_datasets,
    register_dataset,
)

logger = logging.getLogger("AI-Research-Assistant.SQL")

_DISALLOWED_SQL_KEYWORDS = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|LOAD_EXTENSION)\b",
    re.IGNORECASE,
)


def sanitize_table_name(source_name: str, subtable: str | None = None) -> str:
    """Create a deterministic, SQLite-safe ds_* table identifier."""
    stem = Path(source_name).stem.lower()
    raw = f"{stem}_{subtable.lower()}" if subtable else stem
    slug = re.sub(r"[^a-z0-9]+", "_", raw).strip("_") or "dataset"
    return f"ds_{slug[:45]}"


def _normalize_column_names(columns) -> list[str]:
    seen: dict[str, int] = {}
    cleaned: list[str] = []
    for idx, col in enumerate(columns):
        slug = re.sub(r"[^a-zA-Z0-9_]+", "_", str(col).strip()).strip("_").lower() or f"col_{idx}"
        if slug[0].isdigit():
            slug = f"c_{slug}"
        count = seen.get(slug, 0)
        seen[slug] = count + 1
        cleaned.append(slug if count == 0 else f"{slug}_{count}")
    return cleaned


def _write_dataframe_table(df: pd.DataFrame, source_name: str, table_name: str) -> dict:
    init_db()
    df = df.copy()
    df.columns = _normalize_column_names(df.columns)
    with get_connection() as conn:
        df.to_sql(table_name, conn, if_exists="replace", index=False)
        info = conn.execute(f'PRAGMA table_info("{table_name}")').fetchall()

    columns = [{"name": row["name"], "type": row["type"] or "TEXT"} for row in info]
    row_count = int(len(df))
    register_dataset(source_name=source_name, table_name=table_name, row_count=row_count, columns=columns)
    return {
        "source_name": source_name,
        "table_name": table_name,
        "row_count": row_count,
        "columns": columns,
    }


def ingest_structured_file(file) -> dict:
    """Ingest an uploaded .csv, .sqlite, or .db file into SQLite ds_* dataset tables."""
    if hasattr(file, "seek"):
        file.seek(0)
    name = getattr(file, "name", "dataset.csv")
    ext = Path(name).suffix.lower()

    if ext == ".csv":
        df = pd.read_csv(file)
        if df.empty and len(df.columns) == 0:
            raise ValueError(f"CSV file '{name}' has no columns or rows.")
        table_name = sanitize_table_name(name)
        meta = _write_dataframe_table(df, source_name=name, table_name=table_name)
        return {"tables": [meta], "total_rows": meta["row_count"]}

    if ext in {".sqlite", ".db"}:
        raw_bytes = file.read()
        if not raw_bytes:
            raise ValueError(f"SQLite file '{name}' is empty.")
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
                tmp.write(raw_bytes)
                tmp_path = tmp.name

            src_conn = sqlite3.connect(f"file:{Path(tmp_path).resolve().as_posix()}?mode=ro", uri=True)
            try:
                tables = [
                    r[0]
                    for r in src_conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                    ).fetchall()
                ]
                if not tables:
                    raise ValueError(f"No user tables found in SQLite database '{name}'.")

                ingested = []
                total_rows = 0
                for tbl in tables:
                    safe_ident = tbl.replace('"', '""')
                    df = pd.read_sql_query(f'SELECT * FROM "{safe_ident}"', src_conn)
                    target_name = sanitize_table_name(name, tbl if len(tables) > 1 else None)
                    meta = _write_dataframe_table(df, source_name=name, table_name=target_name)
                    ingested.append(meta)
                    total_rows += meta["row_count"]
                return {"tables": ingested, "total_rows": total_rows}
            finally:
                src_conn.close()
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.remove(tmp_path)

    raise ValueError(f"Unsupported structured dataset extension '{ext}'. Use .csv, .sqlite, or .db.")


def validate_read_only_sql(sql: str, max_rows: int = 100) -> str:
    """Validate that sql is a single read-only SELECT/WITH statement and cap row count."""
    cleaned = sql.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:sql)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    cleaned = cleaned.strip().rstrip(";").strip()

    if not cleaned:
        raise ValueError("SQL query is empty.")
    if "--" in cleaned or "/*" in cleaned or "*/" in cleaned:
        raise ValueError("SQL comments are not allowed in read-only queries.")
    if ";" in cleaned:
        raise ValueError("Multiple SQL statements are not allowed.")
    if _DISALLOWED_SQL_KEYWORDS.search(cleaned):
        raise ValueError("Only read-only SELECT queries are permitted.")
    if not re.match(r"^(SELECT|WITH)\b", cleaned, re.IGNORECASE):
        raise ValueError("Query must begin with SELECT or WITH.")

    if not re.search(r"\bLIMIT\s+\d+\b", cleaned, re.IGNORECASE):
        return f"SELECT * FROM ({cleaned}) AS _q LIMIT {max_rows}"
    return cleaned


def _serialize_cell(value):
    if value is None or isinstance(value, (int, float, str, bool)):
        return value
    return str(value)


def execute_read_only_sql(sql: str) -> dict:
    """Execute a validated read-only SQL query against SQLite URI mode=ro."""
    init_db()
    try:
        safe_sql = validate_read_only_sql(sql)
    except ValueError as exc:
        return {
            "sql": sql.strip(),
            "columns": [],
            "rows": [],
            "row_count": 0,
            "error": str(exc),
        }

    try:
        with get_connection(readonly=True) as conn:
            cur = conn.execute(safe_sql)
            columns = [desc[0] for desc in (cur.description or [])]
            raw_rows = cur.fetchall()
        rows = [[_serialize_cell(cell) for cell in tuple(row)] for row in raw_rows]
        return {
            "sql": safe_sql,
            "columns": columns,
            "rows": rows,
            "row_count": len(rows),
            "error": None,
        }
    except Exception as exc:
        return {
            "sql": safe_sql,
            "columns": [],
            "rows": [],
            "row_count": 0,
            "error": str(exc),
        }


def get_sql_schema_summary() -> list[dict]:
    """Introspect SQLite datasets and core system tables with columns and row counts."""
    init_db()
    dataset_names = {d["table_name"] for d in list_datasets()}
    tables_out = []
    with get_connection(readonly=True) as conn:
        rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ).fetchall()
        for row in rows:
            tname = row["name"]
            safe_t = tname.replace('"', '""')
            col_rows = conn.execute(f'PRAGMA table_info("{safe_t}")').fetchall()
            cnt = conn.execute(f'SELECT COUNT(*) AS cnt FROM "{safe_t}"').fetchone()["cnt"]
            tables_out.append(
                {
                    "table_name": tname,
                    "kind": "dataset" if tname in dataset_names or tname.startswith("ds_") else "system",
                    "row_count": int(cnt),
                    "columns": [{"name": c["name"], "type": c["type"] or "TEXT"} for c in col_rows],
                }
            )
    return tables_out


def _heuristic_sql_for_question(question: str, schema: list[dict]) -> str:
    q = question.lower()
    dataset_tables = [t["table_name"] for t in schema if t["kind"] == "dataset"]

    for tname in dataset_tables:
        short = tname[3:] if tname.startswith("ds_") else tname
        if tname.lower() in q or short.replace("_", " ") in q or short in q:
            return f'SELECT * FROM "{tname}" LIMIT 25'

    if any(k in q for k in ("table", "schema", "dataset", "datasets")):
        return "SELECT table_name, source_name, row_count, uploaded_at FROM datasets ORDER BY uploaded_at DESC"
    if any(k in q for k in ("latency", "response time", "performance", "average")):
        return (
            "SELECT COUNT(*) AS total_queries, "
            "ROUND(AVG(retrieval_time), 3) AS avg_retrieval_s, "
            "ROUND(AVG(generation_time), 3) AS avg_generation_s "
            "FROM messages"
        )
    if any(k in q for k in ("agent", "trace", "workflow")):
        return (
            "SELECT agent_name, COUNT(*) AS runs, ROUND(AVG(latency_ms), 1) AS avg_latency_ms "
            "FROM agent_runs GROUP BY agent_name ORDER BY runs DESC"
        )
    if any(k in q for k in ("message", "history", "recent queries", "questions asked")):
        return "SELECT id, session_id, question, retrieval_time, generation_time, created_at FROM messages ORDER BY id DESC LIMIT 20"
    if dataset_tables and any(k in q for k in ("row", "rows", "data", "csv", "sqlite", "sql")):
        return f'SELECT * FROM "{dataset_tables[0]}" LIMIT 25'

    return "SELECT source_name, file_type, chunk_count, uploaded_at FROM documents ORDER BY uploaded_at DESC"


def _format_schema_for_prompt(schema: list[dict]) -> str:
    lines = []
    for tbl in schema:
        cols = ", ".join(f"{c['name']} ({c['type']})" for c in tbl["columns"])
        lines.append(f"- {tbl['table_name']} [{tbl['kind']}, {tbl['row_count']} rows]: {cols}")
    return "\n".join(lines)


def run_text_to_sql(question: str) -> dict:
    """Translate a natural-language question to read-only SQLite SQL and execute it."""
    schema = get_sql_schema_summary()
    if not schema:
        return {
            "sql": "",
            "columns": [],
            "rows": [],
            "row_count": 0,
            "error": "No SQLite tables found.",
            "mode": "empty",
        }

    if not is_api_configured():
        heuristic_sql = _heuristic_sql_for_question(question, schema)
        res = execute_read_only_sql(heuristic_sql)
        res["mode"] = "heuristic"
        return res

    schema_text = _format_schema_for_prompt(schema)
    prompt = f"""You are an expert SQLite SQL analyst. Convert the user's question into a SINGLE valid read-only SQLite SELECT query.

Available SQLite Schema:
{schema_text}

Rules:
1. Return ONLY the SQL query (no explanation, no markdown fences if possible).
2. Use ONLY SELECT or WITH ... SELECT. Never mutate data.
3. Quote table or column names with double quotes if needed.
4. Add a reasonable LIMIT (<= 50) for row listings.

Question: {question}

SQL:"""

    try:
        response = generate_content_with_retry(prompt)
        candidate_sql = getattr(response, "text", "") or ""
        result = execute_read_only_sql(candidate_sql)

        if result["error"]:
            retry_prompt = (
                f"The previous SQLite query failed with error: {result['error']}\n"
                f"Schema:\n{schema_text}\n"
                f"Original question: {question}\n"
                f"Failed SQL: {result['sql']}\n"
                "Fix the SQL query and return ONLY a valid read-only SQLite SELECT query:"
            )
            retry_resp = generate_content_with_retry(retry_prompt)
            fixed_sql = getattr(retry_resp, "text", "") or ""
            result = execute_read_only_sql(fixed_sql)
        result["mode"] = "llm"
        return result
    except Exception as exc:
        logger.warning(f"LLM Text-to-SQL failed ({exc}); using deterministic fallback SQL.")
        heuristic_sql = _heuristic_sql_for_question(question, schema)
        res = execute_read_only_sql(heuristic_sql)
        res["mode"] = "heuristic_fallback"
        return res
