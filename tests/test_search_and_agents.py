from types import SimpleNamespace
import pytest

from src import llm, search, sql_agent
from src.agents import graph as agent_graph
from src.ingest import ingest_document
from tests.test_ingestion_and_store import FakeUploadedFile
from tests.test_sql import FakeBinaryFile


@pytest.fixture
def isolated_env(tmp_path, monkeypatch):
    monkeypatch.setenv("CHROMA_DB_PATH", str(tmp_path / "chroma_agents"))
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "agents_docs")
    monkeypatch.setenv("SQLITE_DB_PATH", str(tmp_path / "agents.db"))

    def fake_embed(texts):
        out = []
        for t in texts:
            low = t.lower()
            if "python" in low:
                out.append([1.0, 0.0, 0.0])
            elif "rust" in low:
                out.append([0.0, 1.0, 0.0])
            else:
                out.append([0.7, 0.7, 0.0])
        return out

    monkeypatch.setattr("src.ingest.create_embeddings", fake_embed)
    monkeypatch.setattr("src.rag.create_embeddings", fake_embed)
    monkeypatch.setattr("src.search.create_embeddings", fake_embed)
    return tmp_path


def test_knowledge_base_search_modes(isolated_env):
    ingest_document(FakeUploadedFile("python.txt", b"Python supports dynamic typing and rapid RAG prototyping."))
    ingest_document(FakeUploadedFile("rust.txt", b"Rust enforces ownership and zero-cost memory safety."))

    kw_res = search.search_knowledge_base("ownership", mode="keyword")
    assert kw_res["total"] == 1
    assert kw_res["results"][0]["source"] == "rust.txt"
    assert "ownership" in kw_res["results"][0]["matched_terms"]

    hybrid_res = search.search_knowledge_base(
        "Python typing",
        mode="hybrid",
        source_filter=["python.txt"],
    )
    assert hybrid_res["total"] == 1
    assert hybrid_res["results"][0]["source"] == "python.txt"


def test_langgraph_hybrid_sql_and_rag_workflow(isolated_env, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)

    ingest_document(FakeUploadedFile("architecture.txt", b"LangGraph coordinates Planner, RAG, SQL, and Verifier nodes."))
    sql_agent.ingest_structured_file(FakeBinaryFile("scores.csv", b"agent,score\nPlanner,98\nSQL,94\n"))

    out = agent_graph.run_multi_agent_query(
        "Summarize architecture and show scores table",
        enable_web_search=False,
    )
    agents_ran = [s["agent"] for s in out["agent_trace"]]
    assert "Planner" in agents_ran
    assert "RAG Retriever" in agents_ran
    assert "SQL Analyst" in agents_ran
    assert "Synthesizer" in agents_ran
    assert "Verifier" in agents_ran
    assert out["sql_result"]["row_count"] == 2
    assert len(out["sources"]) == 1
    assert len(out["plan_steps"]) >= 3


def test_langgraph_verifier_escalates_to_web_on_insufficient_local_answer(isolated_env, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    ingest_document(FakeUploadedFile("local.txt", b"Local note about internal metrics only."))

    monkeypatch.setattr(
        agent_graph,
        "web_search",
        lambda q, max_results=5: {
            "results": [{"title": "LangGraph Docs", "url": "https://example.com/lg", "snippet": "LangGraph builds stateful multi-agent graphs."}],
            "latency": 0.05,
            "error": None,
        },
    )

    def fake_llm(prompt):
        if "determine if it has a comparison intent" in prompt:
            return SimpleNamespace(text="NO")
        if "WEB SEARCH CONTEXT" in prompt:
            return SimpleNamespace(text="LangGraph builds stateful multi-agent graphs [Web: LangGraph Docs](https://example.com/lg).")
        return SimpleNamespace(text="I cannot find the answer to this question in the available sources.")

    monkeypatch.setattr(llm.model, "generate_content", fake_llm)

    out = agent_graph.run_multi_agent_query(
        "What is LangGraph?",
        enable_web_search=True,
    )
    agents_ran = [s["agent"] for s in out["agent_trace"]]
    assert "Web Researcher" in agents_ran
    assert len(out["web_results"]) == 1
    assert "LangGraph Docs" in out["answer"]
