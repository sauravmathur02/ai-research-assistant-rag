def test_preview_upload_search_and_dataset_lifecycle(client, auth_headers):
    preview = client.post(
        "/api/documents/preview",
        files=[
            ("files", ("notes.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("metrics.csv", b"name,val\na,1\nb,2\n", "text/csv")),
            ("files", ("bad.exe", b"binary", "application/octet-stream")),
            ("files", ("blank.txt", b"   ", "text/plain")),
        ],
        headers=auth_headers,
    )
    assert preview.status_code == 200
    previews = {p["name"]: p for p in preview.json()["previews"]}
    assert previews["notes.txt"]["error"] is None
    assert previews["metrics.csv"]["kind"] == "dataset"
    assert previews["bad.exe"]["error"]
    assert previews["blank.txt"]["error"]

    upload = client.post(
        "/api/documents/upload",
        files=[
            ("files", ("notes.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("dup.txt", b"RAG uses vector retrieval.", "text/plain")),
            ("files", ("metrics.csv", b"name,val\na,1\nb,2\n", "text/csv")),
        ],
        headers=auth_headers,
    )
    assert upload.status_code == 200
    payload = upload.json()
    assert {r["name"]: r["status"] for r in payload["results"]} == {
        "notes.txt": "indexed",
        "dup.txt": "duplicate",
        "metrics.csv": "indexed",
    }
    assert payload["total_rows"] == 2 and payload["chunks_count"] == 1 and payload["datasets_count"] == 1

    res = client.post("/api/search", json={"query": "vector retrieval", "mode": "keyword"}, headers=auth_headers)
    assert res.json()["total"] == 1
    res = client.post("/api/search", json={"query": "vector retrieval", "mode": "hybrid"}, headers=auth_headers)
    assert res.json()["results"][0]["source"] == "notes.txt"

    sql = client.post("/api/sql", json={"sql": "SELECT name, val FROM ds_metrics ORDER BY val DESC"}, headers=auth_headers)
    assert sql.json()["rows"][0] == ["b", 2]

    assert client.delete("/api/datasets/ds_metrics", headers=auth_headers).status_code == 200
    assert client.delete("/api/documents/notes.txt", headers=auth_headers).status_code == 200
    assert client.delete("/api/documents/notes.txt", headers=auth_headers).status_code == 404


def test_upload_limits_and_content_validation(client, auth_headers, monkeypatch):
    monkeypatch.setenv("MAX_UPLOAD_MB", "0.001")
    monkeypatch.setenv("MAX_FILES_PER_UPLOAD", "2")
    monkeypatch.setenv("GUEST_MAX_DOCUMENTS", "1")
    from src.config import get_settings

    get_settings.cache_clear()

    too_many = client.post(
        "/api/documents/upload",
        files=[("files", (f"f{i}.txt", b"x", "text/plain")) for i in range(3)],
        headers=auth_headers,
    )
    assert too_many.status_code == 413

    res = client.post(
        "/api/documents/upload",
        files=[
            ("files", ("big.txt", b"a" * 5000, "text/plain")),
            ("files", ("fake.pdf", b"not really a pdf", "application/pdf")),
        ],
        headers=auth_headers,
    ).json()
    errors = {r["name"]: r["error"] for r in res["results"]}
    assert "upload limit" in errors["big.txt"]
    assert "does not look like" in errors["fake.pdf"]

    ok = client.post("/api/documents/upload", files=[("files", ("one.txt", b"first doc", "text/plain"))], headers=auth_headers)
    assert ok.json()["results"][0]["status"] == "indexed"
    over = client.post("/api/documents/upload", files=[("files", ("two.txt", b"second doc", "text/plain"))], headers=auth_headers)
    assert "Document limit" in over.json()["results"][0]["error"]


def test_clear_documents_resets_workspace(client, auth_headers):
    client.post(
        "/api/documents/upload",
        files=[("files", ("a.txt", b"alpha", "text/plain")), ("files", ("m.csv", b"x\n1\n", "text/csv"))],
        headers=auth_headers,
    )
    cleared = client.delete("/api/documents", headers=auth_headers).json()
    assert cleared["documents_count"] == 0 and cleared["datasets_count"] == 0
