"""Tenant-scoped vector store on Postgres + pgvector.

Every function takes ``user_id`` first and filters on it; there is no code path that reads
chunks across tenants. Per-tenant corpora are small (quota-capped), so search is an exact
cosine KNN over the tenant's rows (100% recall) served by the (user_id, source_name) index.
"""

import logging
import re

from sqlalchemy import delete, func, select, text

from src.db import session_scope
from src.models import Chunk, Document

logger = logging.getLogger("ara.vector_store")


def get_distance_metric() -> str:
    """All embeddings are compared with cosine distance (pgvector ``<=>``)."""
    return "cosine"


def store_chunks(
    user_id: str,
    chunks: list[str],
    embeddings: list[list[float]],
    source_name: str,
    content_hash: str | None = None,
    file_type: str = "txt",
    size_bytes: int = 0,
) -> int:
    """Insert or replace a document and its chunks atomically. Returns the document id."""
    if not chunks:
        raise ValueError("No chunks to store.")
    if len(chunks) != len(embeddings):
        raise ValueError("chunks and embeddings must have the same length.")

    with session_scope() as s:
        s.execute(delete(Document).where(Document.user_id == user_id, Document.source_name == source_name))
        doc = Document(
            user_id=user_id,
            source_name=source_name,
            file_type=file_type,
            content_hash=content_hash,
            chunk_count=len(chunks),
            size_bytes=size_bytes,
        )
        s.add(doc)
        s.flush()
        s.add_all(
            Chunk(
                document_id=doc.id,
                user_id=user_id,
                source_name=source_name,
                chunk_index=i,
                content=chunk,
                embedding=emb,
            )
            for i, (chunk, emb) in enumerate(zip(chunks, embeddings))
        )
        return doc.id


def find_document_by_hash(user_id: str, content_hash: str) -> str | None:
    if not content_hash:
        return None
    with session_scope() as s:
        return s.scalar(
            select(Document.source_name)
            .where(Document.user_id == user_id, Document.content_hash == content_hash)
            .limit(1)
        )


def search(user_id: str, query_embedding: list[float], k: int = 5, targeted_docs: list[str] | None = None) -> list[dict]:
    """Return the top-k chunks by cosine distance, optionally restricted to targeted_docs."""
    distance = Chunk.embedding.cosine_distance(query_embedding).label("distance")
    stmt = select(Chunk.source_name, Chunk.chunk_index, Chunk.content, distance).where(Chunk.user_id == user_id)
    if targeted_docs:
        stmt = stmt.where(Chunk.source_name.in_(targeted_docs))
    stmt = stmt.order_by(distance).limit(max(1, k))
    with session_scope() as s:
        rows = s.execute(stmt).all()
    return [
        {"source": r.source_name, "chunk_index": r.chunk_index, "content": r.content, "distance": float(r.distance)}
        for r in rows
    ]


def keyword_candidates(
    user_id: str, terms: list[str], targeted_docs: list[str] | None = None, limit: int = 200
) -> list[dict]:
    """Full-text candidate retrieval (GIN-indexed tsvector) for keyword search mode."""
    safe_terms = [t for t in (re.sub(r"[^\w]", "", term) for term in terms) if t]
    if not safe_terms:
        return []
    tsquery = func.to_tsquery("english", " | ".join(safe_terms))
    rank = func.ts_rank(Chunk.tsv, tsquery).label("rank")
    stmt = (
        select(Chunk.source_name, Chunk.chunk_index, Chunk.content, rank)
        .where(Chunk.user_id == user_id, Chunk.tsv.op("@@")(tsquery))
        .order_by(rank.desc())
        .limit(limit)
    )
    if targeted_docs:
        stmt = stmt.where(Chunk.source_name.in_(targeted_docs))
    with session_scope() as s:
        rows = s.execute(stmt).all()
    return [{"source": r.source_name, "chunk_index": r.chunk_index, "content": r.content, "rank": float(r.rank)} for r in rows]


def delete_document(user_id: str, source_name: str) -> bool:
    with session_scope() as s:
        res = s.execute(delete(Document).where(Document.user_id == user_id, Document.source_name == source_name))
        return (res.rowcount or 0) > 0


def reset_collection(user_id: str) -> None:
    with session_scope() as s:
        s.execute(delete(Document).where(Document.user_id == user_id))


def get_uploaded_documents(user_id: str) -> list[str]:
    with session_scope() as s:
        return list(s.scalars(select(Document.source_name).where(Document.user_id == user_id).order_by(Document.source_name)))


def list_document_records(user_id: str) -> list[dict]:
    with session_scope() as s:
        docs = s.scalars(select(Document).where(Document.user_id == user_id).order_by(Document.source_name)).all()
        return [
            {
                "name": d.source_name,
                "file_type": d.file_type,
                "chunks": d.chunk_count,
                "size_bytes": d.size_bytes,
                "uploaded_at": d.uploaded_at.isoformat(),
            }
            for d in docs
        ]


def get_document_chunk_counts(user_id: str) -> dict[str, int]:
    with session_scope() as s:
        rows = s.execute(
            select(Document.source_name, Document.chunk_count).where(Document.user_id == user_id).order_by(Document.source_name)
        ).all()
    return {r.source_name: int(r.chunk_count) for r in rows}


def get_stored_chunks_count(user_id: str) -> int:
    with session_scope() as s:
        return int(s.scalar(select(func.count()).select_from(Chunk).where(Chunk.user_id == user_id)) or 0)


def copy_documents(from_user_id: str, to_user_id: str) -> int:
    """Clone a template workspace's documents and chunks (used to seed guest demo data)."""
    with session_scope() as s:
        docs = s.scalars(select(Document).where(Document.user_id == from_user_id)).all()
        for d in docs:
            new_doc = Document(
                user_id=to_user_id,
                source_name=d.source_name,
                file_type=d.file_type,
                content_hash=d.content_hash,
                chunk_count=d.chunk_count,
                size_bytes=d.size_bytes,
            )
            s.add(new_doc)
            s.flush()
            s.execute(
                text(
                    """
                    INSERT INTO chunks (document_id, user_id, source_name, chunk_index, content, embedding)
                    SELECT :new_doc, :to_user, source_name, chunk_index, content, embedding
                    FROM chunks WHERE document_id = :old_doc
                    """
                ),
                {"new_doc": new_doc.id, "to_user": to_user_id, "old_doc": d.id},
            )
        return len(docs)
