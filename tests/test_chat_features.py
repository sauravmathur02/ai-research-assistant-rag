from tests.conftest import guest_headers


def _ask(client, headers):
    client.post(
        "/api/documents/upload",
        files=[("files", ("a.txt", b"Ownership prevents data races in Rust.", "text/plain"))],
        headers=headers,
    )
    sid = client.post("/api/sessions", json={"title": "t"}, headers=headers).json()["session"]["id"]
    res = client.post("/api/query", json={"question": "What prevents data races?", "session_id": sid}, headers=headers).json()
    return sid, res


def test_sources_include_keyword_score(client, auth_headers):
    _sid, res = _ask(client, auth_headers)
    assert "keyword_score" in res["sources"][0]


def test_rename_session_and_isolation(client, auth_headers):
    sid, _ = _ask(client, auth_headers)
    res = client.patch(f"/api/sessions/{sid}", json={"title": "Rust safety"}, headers=auth_headers)
    assert res.status_code == 200 and res.json()["session"]["title"] == "Rust safety"
    other = guest_headers(client)
    assert client.patch(f"/api/sessions/{sid}", json={"title": "x"}, headers=other).status_code == 404
    assert client.patch(f"/api/sessions/{sid}", json={"title": ""}, headers=auth_headers).status_code == 422


def test_feedback_roundtrip_and_analytics(client, auth_headers):
    sid, res = _ask(client, auth_headers)
    mid = res["message_id"]
    assert client.post(f"/api/messages/{mid}/feedback", json={"value": 1}, headers=auth_headers).status_code == 200
    msgs = client.get(f"/api/sessions/{sid}", headers=auth_headers).json()["messages"]
    assert msgs[0]["feedback"] == 1
    assert client.get("/api/analytics/history", headers=auth_headers).json()["feedback"] == {"helpful": 1, "not_helpful": 0}
    assert client.post(f"/api/messages/{mid}/feedback", json={"value": 0}, headers=auth_headers).status_code == 200
    assert client.get(f"/api/sessions/{sid}", headers=auth_headers).json()["messages"][0]["feedback"] is None
    assert client.post(f"/api/messages/{mid}/feedback", json={"value": 5}, headers=auth_headers).status_code == 422
    other = guest_headers(client)
    assert client.post(f"/api/messages/{mid}/feedback", json={"value": -1}, headers=other).status_code == 404
