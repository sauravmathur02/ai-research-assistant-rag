import hashlib
from src.document_loader import extract_text
from src.chunker import chunk_text
from src.embedding import create_embeddings
from src.vector_store import (
    store_chunks,
    find_document_by_hash,
    get_uploaded_documents,
)


def ingest_document_with_status(file, skip_duplicates: bool = True) -> dict:
    """Extract, chunk, embed, and store a document, returning ingestion status metadata."""
    source_name = getattr(file, "name", "unknown")
    text = extract_text(file)
    if not text or not text.strip():
        raise ValueError(f"No extractable text found in '{source_name}'.")

    content_hash = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
    existing_docs = set(get_uploaded_documents())
    replaced = source_name in existing_docs

    duplicate_source = find_document_by_hash(content_hash)
    if duplicate_source and duplicate_source != source_name and skip_duplicates:
        return {
            "chunks": 0,
            "duplicate_of": duplicate_source,
            "replaced": False,
        }

    chunks = chunk_text(text)
    if not chunks:
        raise ValueError(f"Could not split '{source_name}' into non-empty chunks.")

    embeddings = create_embeddings(chunks)
    store_chunks(
        chunks,
        embeddings,
        source_name=source_name,
        content_hash=content_hash,
    )

    return {
        "chunks": len(chunks),
        "duplicate_of": None,
        "replaced": replaced,
    }


def ingest_document(file) -> int:
    """Ingest a document and return the number of indexed chunks."""
    result = ingest_document_with_status(file, skip_duplicates=False)
    return result["chunks"]
