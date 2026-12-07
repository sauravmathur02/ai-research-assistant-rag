"""Document ingestion: extract -> chunk -> embed -> store (tenant-scoped)."""

import hashlib
from pathlib import Path

from src.chunker import chunk_text
from src.document_loader import extract_text
from src.embedding import create_embeddings
from src.vector_store import find_document_by_hash, get_uploaded_documents, store_chunks

MAX_CHUNKS_PER_DOCUMENT = 400


def ingest_document_with_status(user_id: str, file, skip_duplicates: bool = True) -> dict:
    """Extract, chunk, embed, and store a document, returning ingestion status metadata."""
    source_name = getattr(file, "name", "unknown")
    text = extract_text(file)
    if not text or not text.strip():
        raise ValueError(f"No extractable text found in '{source_name}'.")

    content_hash = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
    replaced = source_name in set(get_uploaded_documents(user_id))

    duplicate_source = find_document_by_hash(user_id, content_hash)
    if duplicate_source and duplicate_source != source_name and skip_duplicates:
        return {"chunks": 0, "duplicate_of": duplicate_source, "replaced": False}

    chunks = chunk_text(text)
    if not chunks:
        raise ValueError(f"Could not split '{source_name}' into non-empty chunks.")
    if len(chunks) > MAX_CHUNKS_PER_DOCUMENT:
        raise ValueError(
            f"'{source_name}' is too large for the demo ({len(chunks)} chunks; limit {MAX_CHUNKS_PER_DOCUMENT})."
        )

    embeddings = create_embeddings(chunks)
    store_chunks(
        user_id,
        chunks,
        embeddings,
        source_name=source_name,
        content_hash=content_hash,
        file_type=Path(source_name).suffix.lstrip(".").lower() or "txt",
        size_bytes=int(getattr(file, "size", 0) or 0),
    )
    return {"chunks": len(chunks), "duplicate_of": None, "replaced": replaced}
