import io
from docx import Document
import pytest

from src.chunker import chunk_text
from src.document_loader import extract_text
from src.ingest import ingest_document, ingest_document_with_status
from src.vector_store import (
    delete_document,
    get_distance_metric,
    get_stored_chunks_count,
    get_uploaded_documents,
    search,
)


class FakeUploadedFile(io.BytesIO):
    def __init__(self, name: str, data: bytes):
        super().__init__(data)
        self.name = name
        self.size = len(data)


@pytest.fixture
def isolated_chroma(tmp_path, monkeypatch):
    db_dir = tmp_path / "chroma_test"
    monkeypatch.setenv("CHROMA_DB_PATH", str(db_dir))
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "test_collection")
    return db_dir


def test_extract_text_resets_cursor_and_handles_uppercase_ext():
    f = FakeUploadedFile("NOTES.TXT", b"\xef\xbb\xbfHello RAG world!")
    f.read()  # advance pointer to EOF to verify seek(0)
    assert extract_text(f) == "Hello RAG world!"


def test_extract_text_docx_paragraphs_and_tables():
    doc = Document()
    doc.add_paragraph("First paragraph about embeddings.")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Model"
    table.cell(0, 1).text = "MiniLM"
    buf = io.BytesIO()
    doc.save(buf)
    f = FakeUploadedFile("spec.DOCX", buf.getvalue())

    text = extract_text(f)
    assert "First paragraph about embeddings." in text
    assert "Model | MiniLM" in text


def test_chunk_text_blank_returns_empty():
    assert chunk_text("") == []
    assert chunk_text("   \n\t  ") == []


def test_ingest_empty_document_raises_value_error(isolated_chroma):
    empty_file = FakeUploadedFile("empty.txt", b"   \n ")
    with pytest.raises(ValueError, match="No extractable text"):
        ingest_document(empty_file)
    assert get_stored_chunks_count() == 0


def test_ingest_duplicate_detection_and_replacement(isolated_chroma, monkeypatch):
    monkeypatch.setattr("src.ingest.create_embeddings", lambda chunks: [[0.1, 0.2, 0.3] for _ in chunks])

    content = b"Retrieval-Augmented Generation grounds LLM answers in retrieved documents."
    f1 = FakeUploadedFile("doc_a.txt", content)
    f2 = FakeUploadedFile("doc_b.txt", content)

    res1 = ingest_document_with_status(f1, skip_duplicates=True)
    assert res1["chunks"] == 1
    assert res1["duplicate_of"] is None
    assert res1["replaced"] is False

    res2 = ingest_document_with_status(f2, skip_duplicates=True)
    assert res2["chunks"] == 0
    assert res2["duplicate_of"] == "doc_a.txt"
    assert get_uploaded_documents() == ["doc_a.txt"]

    # Re-uploading same filename replaces existing chunks cleanly
    f1_updated = FakeUploadedFile("doc_a.txt", b"Updated content about ChromaDB and embeddings.")
    res3 = ingest_document_with_status(f1_updated, skip_duplicates=True)
    assert res3["chunks"] == 1
    assert res3["replaced"] is True
    assert get_stored_chunks_count() == 1

    delete_document("doc_a.txt")
    assert get_stored_chunks_count() == 0


def test_search_handles_empty_collection_and_large_k(isolated_chroma, monkeypatch):
    empty_res = search([0.1, 0.2, 0.3], k=10)
    assert empty_res["documents"] == [[]]

    monkeypatch.setattr("src.ingest.create_embeddings", lambda chunks: [[1.0, 0.0, 0.0] for _ in chunks])
    ingest_document(FakeUploadedFile("single.txt", b"Only one chunk in the vector store."))

    assert get_distance_metric() == "cosine"
    res = search([1.0, 0.0, 0.0], k=20)
    assert len(res["documents"][0]) == 1
