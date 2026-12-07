from src.sql_agent import execute_read_only_sql
from src.vector_store import get_uploaded_documents
from src.workspace import TEMPLATE_USER_ID, ensure_template_workspace


def test_template_is_indexed_once_and_copied_to_new_guests(client):
    ensure_template_workspace()
    template_docs = get_uploaded_documents(TEMPLATE_USER_ID)
    assert {"rag_overview.txt", "vector_databases.txt", "llm_agents.txt"} <= set(template_docs)

    ensure_template_workspace()  # unchanged fingerprint: no-op
    assert get_uploaded_documents(TEMPLATE_USER_ID) == template_docs

    res = client.post("/api/auth/guest", json={})
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}
    user_id = res.json()["user"]["id"]
    docs = client.get("/api/documents", headers=headers).json()
    assert {d["name"] for d in docs["documents"]} == set(template_docs)
    assert docs["datasets"][0]["table_name"] == "ds_model_benchmarks"

    out = execute_read_only_sql(user_id, "SELECT COUNT(*) FROM ds_model_benchmarks WHERE open_weights = 'yes'")
    assert out["rows"] == [[5]]

    answer = client.post("/api/query", json={"question": "What is pgvector?"}, headers=headers).json()
    assert any(s["source"] == "vector_databases.txt" for s in answer["sources"])
