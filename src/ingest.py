"""Document ingestion: extract segments -> structure-aware chunk -> embed -> store (tenant-scoped)."""

from collections.abc import Callable
import hashlib
from pathlib import Path

from src.chunker import chunk_segments
from src.document_loader import extract_segments
from src.embedding import create_embeddings
from src.vector_store import find_document_by_hash, get_uploaded_documents, store_chunks

MAX_CHUNKS_PER_DOCUMENT = 400


def ingest_document_with_status(
    user_id: str,
    file,
    skip_duplicates: bool = True,
    on_stage: Callable[[str], None] | None = None,
) -> dict:
    """Extract, structure-chunk, embed, and store a document, returning ingestion status metadata."""
    source_name = getattr(file, "name", "unknown")
    if on_stage:
        on_stage("parsing")

    segments = extract_segments(file)
    text = "\n\n".join(seg["text"] for seg in segments if seg.get("text"))
    if not text or not text.strip():
        raise ValueError(f"No extractable text found in '{source_name}'.")

    content_hash = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
    replaced = source_name in set(get_uploaded_documents(user_id))

    duplicate_source = find_document_by_hash(user_id, content_hash)
    if duplicate_source and duplicate_source != source_name and skip_duplicates:
        return {"chunks": 0, "duplicate_of": duplicate_source, "replaced": False, "content_hash": content_hash}

    if on_stage:
        on_stage("chunking")
    chunk_items = chunk_segments(segments)
    if not chunk_items:
        raise ValueError(f"Could not split '{source_name}' into non-empty chunks.")
    if len(chunk_items) > MAX_CHUNKS_PER_DOCUMENT:
        raise ValueError(
            f"'{source_name}' is too large for the demo ({len(chunk_items)} chunks; limit {MAX_CHUNKS_PER_DOCUMENT})."
        )

    if on_stage:
        on_stage("indexing")
    texts = [c["content"] for c in chunk_items]
    embeddings = create_embeddings(texts)
    store_chunks(
        user_id,
        texts,
        embeddings,
        source_name=source_name,
        content_hash=content_hash,
        file_type=Path(source_name).suffix.lstrip(".").lower() or "txt",
        size_bytes=int(getattr(file, "size", 0) or 0),
        chunk_meta=[{"page": c.get("page"), "section": c.get("section")} for c in chunk_items],
    )
    return {"chunks": len(chunk_items), "duplicate_of": None, "replaced": replaced, "content_hash": content_hash}
