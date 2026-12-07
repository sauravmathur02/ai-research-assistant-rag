from types import SimpleNamespace
from google.api_core.exceptions import ResourceExhausted
import pytest

from src import llm, rag
from src.ingest import ingest_document
from tests.test_ingestion_and_store import FakeUploadedFile


@pytest.fixture
def isolated_chroma(tmp_path, monkeypatch):
    db_dir = tmp_path / "chroma_rag_test"
    monkeypatch.setenv("CHROMA_DB_PATH", str(db_dir))
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "rag_test_collection")
    return db_dir


def test_api_key_ignores_placeholders(monkeypatch):
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    assert llm.get_api_key() == ""
    assert llm.is_api_configured() is False

    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_API_KEY", "real-fallback-key-123")
    assert llm.get_api_key() == "real-fallback-key-123"
    assert llm.is_api_configured() is True


def test_word_boundary_document_routing(monkeypatch):
    docs = ["ai.pdf", "rag.txt", "all_notes.txt"]
    # Should NOT match substrings inside unrelated words
    assert rag.extract_targeted_documents("What training data fragment is used?", docs) == []
    # Should match exact stems/filenames with word boundaries
    assert rag.extract_targeted_documents("Summarize ai and rag together", docs) == ["ai.pdf", "rag.txt"]


def test_analyze_query_routing_handles_all_and_filename_containing_all(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    docs = ["all_notes.txt", "resume.pdf"]

    monkeypatch.setattr(llm, "generate_content_with_retry", lambda p: SimpleNamespace(text="ALL"))
    assert llm.analyze_query_routing("General summary", docs) == []

    monkeypatch.setattr(llm, "generate_content_with_retry", lambda p: SimpleNamespace(text='"all_notes.txt"'))
    assert llm.analyze_query_routing("Summarize all notes", docs) == ["all_notes.txt"]


def test_ask_question_empty_db(isolated_chroma):
    answer, sources, ret_t, gen_t, standalone, stats = rag.ask_question("What is RAG?")
    assert "No documents are currently indexed" in answer
    assert sources == []
    assert stats["docs_involved_count"] == 0
    assert stats["fallback_used"] is False


def test_ask_question_offline_fallback_and_single_intent_check(isolated_chroma, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.setattr(
        "src.ingest.create_embeddings",
        lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks],
    )
    monkeypatch.setattr(
        "src.rag.create_embeddings",
        lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks],
    )

    ingest_document(FakeUploadedFile("rag_guide.txt", b"RAG combines vector retrieval with LLM generation."))

    answer, sources, ret_t, gen_t, standalone, stats = rag.ask_question("What is RAG?")
    assert stats["fallback_used"] is True
    assert len(sources) == 1
    assert "[Warning]" in answer
    assert "rag_guide.txt" in answer


def test_ask_question_comparison_mode_with_mocked_llm(isolated_chroma, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")

    def fake_embed(texts):
        return [[1.0, 0.0, 0.0] if "Python" in t else [0.8, 0.6, 0.0] for t in texts]

    monkeypatch.setattr("src.ingest.create_embeddings", fake_embed)
    monkeypatch.setattr("src.rag.create_embeddings", fake_embed)

    ingest_document(FakeUploadedFile("Python_Specs.txt", b"Python is dynamically typed and interpreted."))
    ingest_document(FakeUploadedFile("Cpp_Specs.txt", b"C++ is statically typed and compiled."))

    calls = []

    def fake_generate(prompt):
        calls.append(prompt)
        return SimpleNamespace(
            text="Python is interpreted [Source: Python_Specs.txt (Chunk 0)], while C++ is compiled [Source: Cpp_Specs.txt (Chunk 0)]."
        )

    monkeypatch.setattr(llm.model, "generate_content", fake_generate)

    answer, sources, ret_t, gen_t, standalone, stats = rag.ask_question(
        "Compare Python_Specs and Cpp_Specs"
    )

    # Keyword comparison + filename matching means only 1 LLM call (answer generation) is needed!
    assert len(calls) == 1
    assert stats["comparison_mode"] is True
    assert stats["fallback_used"] is False
    assert stats["docs_involved_count"] == 2
    assert set(stats["contributing_docs"]) == {"Python_Specs.txt", "Cpp_Specs.txt"}
    assert {s["source"] for s in sources} == {"Python_Specs.txt", "Cpp_Specs.txt"}


def test_detect_comparison_intent_only_called_once_per_question(isolated_chroma, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr("src.ingest.create_embeddings", lambda c: [[1.0, 0.0, 0.0] for _ in c])
    monkeypatch.setattr("src.rag.create_embeddings", lambda c: [[1.0, 0.0, 0.0] for _ in c])
    ingest_document(FakeUploadedFile("notes.txt", b"Embeddings represent text as dense vectors."))

    intent_calls = []

    def fake_generate(prompt):
        if "determine if it has a comparison intent" in prompt:
            intent_calls.append(prompt)
            return SimpleNamespace(text="NO")
        return SimpleNamespace(text="Vectors capture semantics [Source: notes.txt (Chunk 0)].")

    monkeypatch.setattr(llm.model, "generate_content", fake_generate)
    rag.ask_question("How do embeddings represent text?")
    assert len(intent_calls) == 1


def test_generate_content_with_retry_backoff(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key")
    sleeps = []
    monkeypatch.setattr("src.llm.time.sleep", lambda s: sleeps.append(s))

    attempts = {"count": 0}

    def always_exhausted(prompt):
        attempts["count"] += 1
        raise ResourceExhausted("quota")

    monkeypatch.setattr(llm.model, "generate_content", always_exhausted)
    with pytest.raises(ResourceExhausted):
        llm.generate_content_with_retry("hello")

    assert attempts["count"] == 3
    assert sleeps == [2.0, 4.0]
