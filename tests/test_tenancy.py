"""Tenant isolation: one user must never see or modify another user's data."""

from tests.conftest import guest_headers

CSV = b"name,score\nalice,9\nbob,7\n"


def _seed(client, headers):
    res = client.post(
        "/api/documents/upload",
        files=[
            ("files", ("secret.txt", b"Project Falcon launch date is March.", "text/plain")),
            ("files", ("scores.csv", CSV, "text/csv")),
        ],
        headers=headers,
    )
    assert res.status_code == 200, res.text
    session = client.post("/api/sessions", json={"title": "private"}, headers=headers).json()["session"]
    client.post("/api/query", json={"question": "When is Falcon launching?", "session_id": session["id"]}, headers=headers)
    return session["id"]


def test_documents_search_and_datasets_are_isolated(client):
    alice, bob = guest_headers(client), guest_headers(client)
    _seed(client, alice)

    bob_docs = client.get("/api/documents", headers=bob).json()
    assert bob_docs["documents"] == [] and bob_docs["datasets"] == []

    search = client.post("/api/search", json={"query": "Falcon launch", "mode": "keyword"}, headers=bob).json()
    assert search["total"] == 0
    semantic = client.post("/api/search", json={"query": "Falcon launch", "mode": "semantic"}, headers=bob).json()
    assert semantic["total"] == 0

    assert client.delete("/api/documents/secret.txt", headers=bob).status_code == 404
    assert client.delete("/api/datasets/ds_scores", headers=bob).status_code == 404
    assert len(client.get("/api/documents", headers=alice).json()["documents"]) == 1


def test_sql_sandbox_only_exposes_own_tables(client):
    alice, bob = guest_headers(client), guest_headers(client)
    _seed(client, alice)

    res = client.post("/api/sql", json={"sql": "SELECT * FROM ds_scores"}, headers=bob).json()
    assert res["error"] and "no such table" in res["error"]
    msgs = client.post("/api/sql", json={"sql": "SELECT COUNT(*) FROM messages"}, headers=bob).json()
    assert msgs["rows"] == [[0]]

    own = client.post("/api/sql", json={"sql": "SELECT COUNT(*) FROM messages"}, headers=alice).json()
    assert own["rows"] == [[1]]
    tables = {t["table_name"] for t in client.get("/api/sql/schema", headers=bob).json()["schema"]}
    assert "ds_scores" not in tables


def test_sessions_are_isolated(client):
    alice, bob = guest_headers(client), guest_headers(client)
    session_id = _seed(client, alice)

    assert client.get(f"/api/sessions/{session_id}", headers=bob).status_code == 404
    assert client.delete(f"/api/sessions/{session_id}", headers=bob).status_code == 404
    assert client.get("/api/sessions", headers=bob).json()["sessions"] == []
    hijack = client.post("/api/query", json={"question": "hi", "session_id": session_id}, headers=bob)
    assert hijack.status_code == 404
    assert client.get("/api/analytics/history", headers=bob).json()["total_queries"] == 0
    assert client.get("/api/analytics/history", headers=alice).json()["total_queries"] == 1
