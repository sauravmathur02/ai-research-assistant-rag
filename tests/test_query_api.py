import json

from src.config import get_settings


def _upload(client, headers):
    client.post(
        "/api/documents/upload",
        files=[
            ("files", ("doc_a.txt", b"Python uses dynamic typing.", "text/plain")),
            ("files", ("doc_b.txt", b"Rust uses static typing and ownership.", "text/plain")),
        ],
        headers=headers,
    )


def _parse_sse(body: str) -> list[tuple[str, dict]]:
    events = []
    for block in body.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines() if ": " in line and not line.startswith(":"))
        if "event" in lines:
            events.append((lines["event"], json.loads(lines["data"])))
    return events


def test_multi_agent_query_persists_session_and_analytics(client, auth_headers):
    _upload(client, auth_headers)
    session_id = client.post("/api/sessions", json={"title": "Typing"}, headers=auth_headers).json()["session"]["id"]
    res = client.post(
        "/api/query",
        json={"question": "Compare typing in Python and Rust", "session_id": session_id},
        headers=auth_headers,
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["stats"]["comparison_mode"] is True
    assert data["stats"]["docs_involved_count"] == 2
    assert [s["agent"] for s in data["agent_trace"]][:2] == ["Planner", "RAG Retriever"]
    assert "[Source:" in data["answer"]
    assert data["message_id"] is not None

    detail = client.get(f"/api/sessions/{session_id}", headers=auth_headers).json()
    assert len(detail["messages"]) == 1
    analytics = client.get("/api/analytics/history", headers=auth_headers).json()
    assert analytics["total_queries"] == 1
    assert any(a["agent"] == "Synthesizer" for a in analytics["agent_breakdown"])


def test_single_pass_rag_mode(client, auth_headers):
    _upload(client, auth_headers)
    res = client.post(
        "/api/query", json={"question": "What typing does Rust use?", "use_multi_agent": False}, headers=auth_headers
    )
    assert res.status_code == 200
    assert res.json()["sources"]


def test_streaming_emits_steps_tokens_and_final(client, auth_headers):
    _upload(client, auth_headers)
    with client.stream("POST", "/api/query/stream", json={"question": "What is ownership in Rust?"}, headers=auth_headers) as res:
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("text/event-stream")
        body = "".join(res.iter_text())
    events = _parse_sse(body)
    kinds = [k for k, _ in events]
    assert kinds[0] == "step" and kinds[-1] == "final"
    assert "token" in kinds
    tokens = "".join(e["text"] for k, e in events if k == "token")
    assert tokens.strip() == events[-1][1]["data"]["answer"]


def test_daily_quota_and_byo_key_exemption(client, auth_headers, monkeypatch):
    monkeypatch.setenv("GUEST_DAILY_QUERIES", "1")
    get_settings.cache_clear()
    assert client.post("/api/query", json={"question": "first"}, headers=auth_headers).status_code == 200
    blocked = client.post("/api/query", json={"question": "second"}, headers=auth_headers)
    assert blocked.status_code == 429
    assert blocked.json()["kind"] == "daily_queries"
    assert int(blocked.headers["Retry-After"]) > 0
    stream_blocked = client.post("/api/query/stream", json={"question": "third"}, headers=auth_headers)
    assert stream_blocked.status_code == 429

    byo = {**auth_headers, "X-Gemini-Api-Key": "AIza" + "x" * 35}
    assert client.post("/api/query", json={"question": "with my key"}, headers=byo).status_code == 200
    me = client.get("/api/auth/me", headers=auth_headers).json()
    assert me["quota"]["daily_queries_used"] == 1


def test_per_minute_rate_limit(client, auth_headers, monkeypatch):
    monkeypatch.setenv("REQUESTS_PER_MINUTE", "3")
    get_settings.cache_clear()
    codes = [client.get("/api/documents", headers=auth_headers).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200]
    assert codes[3:] == [429, 429]


def test_validation_errors(client, auth_headers):
    assert client.post("/api/query", json={"question": "   "}, headers=auth_headers).status_code == 422
    assert client.post("/api/query", json={"question": "x" * 5000}, headers=auth_headers).status_code == 422
    assert client.post("/api/query", json={"question": "ok", "session_id": "../etc"}, headers=auth_headers).status_code == 422
    assert client.post("/api/sql", json={}, headers=auth_headers).status_code == 422
