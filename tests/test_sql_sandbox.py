import sqlite3

import pytest

from src.sql_agent import (
    _run_on_conn,
    _sandbox,
    delete_dataset,
    execute_read_only_sql,
    get_sql_schema_summary,
    ingest_structured_file,
    run_text_to_sql,
    sanitize_table_name,
    validate_read_only_sql,
)
from src.sql_store import list_datasets
from tests.conftest import NamedBytesIO


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE ds_x",
        "SELECT 1; DELETE FROM ds_x",
        "SELECT 1 -- sneaky",
        "SELECT /* c */ 1",
        "ATTACH DATABASE 'x' AS y",
        "PRAGMA table_info(ds_x)",
        "UPDATE ds_x SET a = 1",
        "",
        "EXPLAIN SELECT 1",
    ],
)
def test_validator_rejects_unsafe_sql(sql):
    with pytest.raises(ValueError):
        validate_read_only_sql(sql)


def test_validator_caps_rows_and_strips_fences():
    assert validate_read_only_sql("```sql\nSELECT * FROM t;\n```") == "SELECT * FROM (SELECT * FROM t) AS _q LIMIT 100"
    assert validate_read_only_sql("WITH a AS (SELECT 1) SELECT * FROM a LIMIT 5").endswith("LIMIT 5")


def test_sanitize_table_name():
    assert sanitize_table_name("My Sales-2024.csv") == "ds_my_sales_2024"
    assert sanitize_table_name("db.sqlite", "Orders") == "ds_db_orders"


def _sqlite_bytes(tmp_path) -> bytes:
    path = tmp_path / "src.db"
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE orders (id INTEGER, total REAL)")
    conn.execute("CREATE TABLE users (id INTEGER, name TEXT)")
    conn.executemany("INSERT INTO orders VALUES (?, ?)", [(1, 9.5), (2, 20.0)])
    conn.execute("INSERT INTO users VALUES (1, 'ada')")
    conn.commit()
    conn.close()
    return path.read_bytes()


def test_csv_and_sqlite_ingest_query_and_delete(user_id, tmp_path):
    ingest_structured_file(user_id, NamedBytesIO(b"Product Name,Qty\nwidget,3\ngadget,5\n", "sales.csv"))
    res = ingest_structured_file(user_id, NamedBytesIO(_sqlite_bytes(tmp_path), "shop.sqlite"))
    assert {t["table_name"] for t in res["tables"]} == {"ds_shop_orders", "ds_shop_users"}

    out = execute_read_only_sql(user_id, "SELECT product_name, qty FROM ds_sales ORDER BY qty DESC")
    assert out["error"] is None and out["rows"][0] == ["gadget", 5]
    joined = execute_read_only_sql(user_id, "SELECT SUM(total) FROM ds_shop_orders")
    assert joined["rows"] == [[29.5]]

    kinds = {t["table_name"]: t["kind"] for t in get_sql_schema_summary(user_id)}
    assert kinds["ds_sales"] == "dataset" and kinds["messages"] == "system"

    assert delete_dataset(user_id, "ds_sales") is True
    assert "no such table" in execute_read_only_sql(user_id, "SELECT * FROM ds_sales")["error"]
    assert delete_dataset(user_id, "ds_sales") is False
    assert delete_dataset(user_id, "users; DROP") is False
    assert {d["table_name"] for d in list_datasets(user_id)} == {"ds_shop_orders", "ds_shop_users"}


def test_sandbox_connection_is_read_only_even_if_validator_is_bypassed(user_id):
    ingest_structured_file(user_id, NamedBytesIO(b"a\n1\n", "t.csv"))
    with _sandbox(user_id) as conn:
        out = _run_on_conn(conn, "DELETE FROM ds_t")
    assert "readonly" in out["error"].lower()


def test_runaway_query_hits_time_budget(user_id, monkeypatch):
    monkeypatch.setattr("src.sql_agent.QUERY_TIME_BUDGET_SECONDS", 0.2)
    sql = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT COUNT(*) FROM c"
    out = execute_read_only_sql(user_id, sql + " LIMIT 1")
    assert out["error"] == "Query exceeded the time budget."


def test_workspace_size_limit(user_id):
    big = b"col\n" + b"\n".join(b"row-%d-" % i + b"x" * 40 for i in range(5000))
    with pytest.raises(ValueError, match="storage limit"):
        ingest_structured_file(user_id, NamedBytesIO(big, "big.csv"), max_workspace_bytes=10_000)
    assert list_datasets(user_id) == []


def test_invalid_sqlite_upload(user_id):
    with pytest.raises(ValueError):
        ingest_structured_file(user_id, NamedBytesIO(b"SQLite format 3\x00garbage", "bad.db"))


def test_text_to_sql_with_fake_llm_and_self_correction(user_id, monkeypatch):
    ingest_structured_file(user_id, NamedBytesIO(b"name,val\na,1\n", "m.csv"))
    out = run_text_to_sql(user_id, "list tables")
    assert out["mode"] == "llm" and out["error"] is None
    assert ["ds_m"] in out["rows"]

    calls = []

    def flaky(prompt, purpose="generic", use_cache=True):
        calls.append(purpose)
        return "SELECT nope FROM ds_m" if purpose == "sql" else "SELECT name, val FROM ds_m"

    monkeypatch.setattr("src.sql_agent.generate_text", flaky)
    fixed = run_text_to_sql(user_id, "show the m data")
    assert calls == ["sql", "sql_fix"]
    assert fixed["rows"] == [["a", 1]]
