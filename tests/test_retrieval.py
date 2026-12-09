import io

from docx import Document as DocxDocument
import pytest

from src import rag
from src.chunker import chunk_text
from src.document_loader import extract_text
from src.ingest import ingest_document_with_status
from src.search import search_knowledge_base
from src.vector_store import (
    copy_documents,
    get_document_chunk_counts,
    get_uploaded_documents,
    keyword_candidates,
    search,
)
from tests.conftest import NamedBytesIO


def _ingest(user_id, name, text):
    return ingest_document_with_status(user_id, NamedBytesIO(text.encode(), name))


def test_extract_text_resets_cursor_and_handles_uppercase_ext():
    f = NamedBytesIO(b"\xef\xbb\xbfHello RAG world!", "NOTES.TXT")
    f.read()
    assert extract_text(f) == "Hello RAG world!"


def test_extract_text_docx_paragraphs_and_tables():
    doc = DocxDocument()
    doc.add_paragraph("First paragraph about embeddings.")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Model"
    table.cell(0, 1).text = "MiniLM"
    buf = io.BytesIO()
    doc.save(buf)
    text = extract_text(NamedBytesIO(buf.getvalue(), "spec.docx"))
    assert "First paragraph about embeddings." in text and "Model | MiniLM" in text


def test_chunk_text_blank_returns_empty():
    assert chunk_text("   \n ") == []


def test_ingest_duplicate_replace_and_empty(user_id):
    assert _ingest(user_id, "a.txt", "Vectors live in pgvector.")["chunks"] == 1
    dup = _ingest(user_id, "b.txt", "Vectors live in pgvector.")
    assert dup["duplicate_of"] == "a.txt"
    replaced = _ingest(user_id, "a.txt", "Now about HNSW indexes instead.")
    assert replaced["replaced"] is True
    assert get_uploaded_documents(user_id) == ["a.txt"]
    with pytest.raises(ValueError):
        _ingest(user_id, "empty.txt", "   ")


def test_vector_search_orders_by_similarity_and_filters(user_id):
    _ingest(user_id, "db.txt", "postgres pgvector cosine index")
    _ingest(user_id, "cook.txt", "pasta tomato basil recipe")
    hits = search(user_id, rag.create_embeddings(["pgvector cosine"])[0], k=2)
    assert [h["source"] for h in hits] == ["db.txt", "cook.txt"]
    assert hits[0]["distance"] < hits[1]["distance"]
    only = search(user_id, rag.create_embeddings(["pgvector"])[0], k=5, targeted_docs=["cook.txt"])
    assert {h["source"] for h in only} == {"cook.txt"}


def test_full_text_keyword_candidates_use_stemming(user_id):
    _ingest(user_id, "idx.txt", "Indexing documents with inverted indexes.")
    assert keyword_candidates(user_id, ["index"])[0]["source"] == "idx.txt"
    assert keyword_candidates(user_id, ["'; DROP TABLE chunks; --"]) == []


def test_search_modes(user_id):
    _ingest(user_id, "rag.txt", "Retrieval augmented generation grounds answers in documents.")
    _ingest(user_id, "misc.txt", "Gardening tips for spring tomatoes.")
    for mode in ("hybrid", "semantic", "keyword"):
        res = search_knowledge_base(user_id, "retrieval augmented generation", mode=mode, top_k=5)
        assert res["results"][0]["source"] == "rag.txt", mode
        assert res["mode"] == mode
    filtered = search_knowledge_base(user_id, "tomatoes", mode="keyword", source_filter=["rag.txt"])
    assert filtered["total"] == 0
    high = search_knowledge_base(user_id, "retrieval", mode="semantic", min_similarity=99)
    assert high["total"] == 0


def test_copy_documents_clones_chunks(user_id, other_user_id):
    _ingest(user_id, "t.txt", "template content about agents")
    assert copy_documents(user_id, other_user_id) == 1
    assert get_document_chunk_counts(other_user_id) == {"t.txt": 1}


def test_word_boundary_document_routing():
    docs = ["ai.txt", "chain.txt", "resume.pdf"]
    assert rag.extract_targeted_documents("what does my resume say", docs) == ["resume.pdf"]
    assert rag.extract_targeted_documents("explain blockchain", ["chain.txt"]) == []


def test_ask_question_empty_workspace(user_id):
    answer, sources, *_rest, stats = rag.ask_question(user_id, "anything?")
    assert "No documents" in answer and sources == [] and stats["docs_involved_count"] == 0


def test_ask_question_falls_back_when_llm_fails(user_id, monkeypatch):
    _ingest(user_id, "a.txt", "Ownership prevents data races in Rust.")

    def boom(*_a, **_k):
        raise RuntimeError("offline")

    monkeypatch.setattr(rag, "generate_answer", boom)
    answer, sources, *_rest, stats = rag.ask_question(user_id, "What prevents data races?")
    assert stats["fallback_used"] is True
    assert "Ownership prevents data races" in answer and sources


def test_comparison_retrieval_covers_every_targeted_document(user_id):
    _ingest(user_id, "py.txt", "Python is dynamically typed.")
    _ingest(user_id, "rs.txt", "Rust is statically typed with a borrow checker.")
    _ingest(user_id, "go.txt", "Go has goroutines.")
    _answer, sources, *_rest, stats = rag.ask_question(user_id, "Compare py.txt and rs.txt typing")
    assert stats["comparison_mode"] is True
    assert {s["source"] for s in sources} >= {"py.txt", "rs.txt"}


def test_reranker_reorders_candidates(user_id, monkeypatch):
    monkeypatch.setenv("RERANKER_ENABLED", "true")
    from src.config import get_settings

    get_settings.cache_clear()
    _ingest(user_id, "x.txt", "alpha topic")
    _ingest(user_id, "y.txt", "beta topic")
    monkeypatch.setattr(rag, "rerank_scores", lambda q, passages: [0.0 if "alpha" in p else 1.0 for p in passages])
    sources, _ = rag.retrieve_relevant_chunks(user_id, "alpha topic")
    assert sources[0]["source"] == "y.txt" and "rerank_score" in sources[0]
