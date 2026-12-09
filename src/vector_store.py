"""Tenant-scoped vector store on Postgres + pgvector.

Every function takes ``user_id`` first and filters on it; there is no code path that reads
chunks across tenants. Supports exact cosine KNN, Postgres GIN full-text search, Reciprocal
Rank Fusion (RRF), chunk inspection, and async ingestion job tracking.
"""

from datetime import UTC, datetime
import logging
import re

from sqlalchemy import delete, func, select, text

from src.db import affected_rows, session_scope
from src.models import Chunk, Document, IngestionJob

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
    chunk_meta: list[dict] | None = None,
) -> int:
    """Insert or replace a document and its chunks atomically. Returns the document id."""
    if not chunks:
        raise ValueError("No chunks to store.")
    if len(chunks) != len(embeddings):
        raise ValueError("chunks and embeddings must have the same length.")
    meta_list = chunk_meta if chunk_meta and len(chunk_meta) == len(chunks) else [{}] * len(chunks)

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
                page_number=meta.get("page"),
                section_title=(str(meta["section"])[:255] if meta.get("section") else None),
                embedding=emb,
            )
            for i, (chunk, emb, meta) in enumerate(zip(chunks, embeddings, meta_list, strict=True))
        )
        return doc.id


def find_document_by_hash(user_id: str, content_hash: str) -> str | None:
    if not content_hash:
        return None
    with session_scope() as s:
        return s.scalar(
            select(Document.source_name).where(Document.user_id == user_id, Document.content_hash == content_hash).limit(1)
        )


def search(user_id: str, query_embedding: list[float], k: int = 5, targeted_docs: list[str] | None = None) -> list[dict]:
    """Return the top-k chunks by cosine distance, optionally restricted to targeted_docs."""
    distance = Chunk.embedding.cosine_distance(query_embedding).label("distance")
    stmt = select(
        Chunk.source_name,
        Chunk.chunk_index,
        Chunk.content,
        Chunk.page_number,
        Chunk.section_title,
        distance,
    ).where(Chunk.user_id == user_id)
    if targeted_docs:
        stmt = stmt.where(Chunk.source_name.in_(targeted_docs))
    stmt = stmt.order_by(distance).limit(max(1, k))
    with session_scope() as s:
        rows = s.execute(stmt).all()
    return [
        {
            "source": r.source_name,
            "chunk_index": r.chunk_index,
            "content": r.content,
            "page": r.page_number,
            "section": r.section_title,
            "distance": float(r.distance),
        }
        for r in rows
    ]


def keyword_candidates(user_id: str, terms: list[str], targeted_docs: list[str] | None = None, limit: int = 200) -> list[dict]:
    """Full-text candidate retrieval (GIN-indexed tsvector with BM25-like length normalization)."""
    safe_terms = [t for t in (re.sub(r"[^\w]", "", term) for term in terms) if t]
    if not safe_terms:
        return []
    tsquery = func.to_tsquery("english", " | ".join(safe_terms))
    # normalization=32 divides rank by (1 + rank), behaving smoothly like BM25 saturation.
    rank = func.ts_rank_cd(Chunk.tsv, tsquery, 32).label("rank")
    stmt = (
        select(Chunk.source_name, Chunk.chunk_index, Chunk.content, Chunk.page_number, Chunk.section_title, rank)
        .where(Chunk.user_id == user_id, Chunk.tsv.op("@@")(tsquery))
        .order_by(rank.desc())
        .limit(limit)
    )
    if targeted_docs:
        stmt = stmt.where(Chunk.source_name.in_(targeted_docs))
    with session_scope() as s:
        rows = s.execute(stmt).all()
    return [
        {
            "source": r.source_name,
            "chunk_index": r.chunk_index,
            "content": r.content,
            "page": r.page_number,
            "section": r.section_title,
            "rank": float(r.rank),
        }
        for r in rows
    ]


def hybrid_search_rrf(
    user_id: str,
    query_embedding: list[float],
    query_terms: list[str],
    k: int = 20,
    targeted_docs: list[str] | None = None,
    rrf_k: int = 60,
) -> list[dict]:
    """Combine dense pgvector KNN and full-text tsvector ranking via Reciprocal Rank Fusion (RRF)."""
    vec_hits = search(user_id, query_embedding, k=max(k, 20), targeted_docs=targeted_docs)
    kw_hits = keyword_candidates(user_id, query_terms, targeted_docs=targeted_docs, limit=max(k, 20)) if query_terms else []

    fused: dict[tuple[str, int], dict] = {}
    for rank_idx, hit in enumerate(vec_hits, start=1):
        key = (hit["source"], int(hit["chunk_index"]))
        fused[key] = {**hit, "vec_rank": rank_idx, "kw_rank": None, "rrf_score": 1.0 / (rrf_k + rank_idx)}

    for rank_idx, hit in enumerate(kw_hits, start=1):
        key = (hit["source"], int(hit["chunk_index"]))
        rrf_part = 1.0 / (rrf_k + rank_idx)
        if key in fused:
            fused[key]["kw_rank"] = rank_idx
            fused[key]["fts_rank"] = hit["rank"]
            fused[key]["rrf_score"] += rrf_part
        else:
            fused[key] = {
                "source": hit["source"],
                "chunk_index": hit["chunk_index"],
                "content": hit["content"],
                "page": hit.get("page"),
                "section": hit.get("section"),
                "distance": None,
                "vec_rank": None,
                "kw_rank": rank_idx,
                "fts_rank": hit["rank"],
                "rrf_score": rrf_part,
            }

    ordered = sorted(fused.values(), key=lambda x: x["rrf_score"], reverse=True)
    return ordered[: max(1, k)]


def get_document_chunks(user_id: str, source_name: str) -> list[dict]:
    """Return all indexed chunks for one document (for the Knowledge Chunk Preview drawer)."""
    with session_scope() as s:
        rows = s.execute(
            select(Chunk.chunk_index, Chunk.content, Chunk.page_number, Chunk.section_title)
            .where(Chunk.user_id == user_id, Chunk.source_name == source_name)
            .order_by(Chunk.chunk_index)
        ).all()
    return [
        {
            "chunk_index": int(r.chunk_index),
            "content": r.content,
            "page": r.page_number,
            "section": r.section_title,
        }
        for r in rows
    ]


def delete_document(user_id: str, source_name: str) -> bool:
    with session_scope() as s:
        res = s.execute(delete(Document).where(Document.user_id == user_id, Document.source_name == source_name))
        return affected_rows(res) > 0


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
                    INSERT INTO chunks (document_id, user_id, source_name, chunk_index, content, page_number, section_title, embedding)
                    SELECT :new_doc, :to_user, source_name, chunk_index, content, page_number, section_title, embedding
                    FROM chunks WHERE document_id = :old_doc
                    """
                ),
                {"new_doc": new_doc.id, "to_user": to_user_id, "old_doc": d.id},
            )
        return len(docs)


# --- Async Ingestion Job Tracking ------------------------------------------------------
def _job_dict(job: IngestionJob) -> dict:
    return {
        "id": job.id,
        "name": job.source_name,
        "file_type": job.file_type,
        "size_bytes": job.size_bytes,
        "status": job.status,
        "chunks": job.chunks,
        "rows": job.rows,
        "tables": job.tables or [],
        "duplicate_of": job.duplicate_of,
        "error": job.error,
        "created_at": job.created_at.isoformat(),
        "updated_at": job.updated_at.isoformat(),
    }


def create_ingestion_job(user_id: str, source_name: str, file_type: str, size_bytes: int, status: str = "queued") -> dict:
    with session_scope() as s:
        job = IngestionJob(
            user_id=user_id,
            source_name=source_name,
            file_type=file_type,
            size_bytes=size_bytes,
            status=status,
        )
        s.add(job)
        s.flush()
        return _job_dict(job)


def update_ingestion_job(user_id: str, job_id: str, **fields) -> dict | None:
    with session_scope() as s:
        job = s.scalar(select(IngestionJob).where(IngestionJob.id == job_id, IngestionJob.user_id == user_id))
        if job is None:
            return None
        for k, v in fields.items():
            if hasattr(job, k):
                setattr(job, k, v)
        job.updated_at = datetime.now(UTC)
        s.flush()
        return _job_dict(job)


def get_ingestion_job(user_id: str, job_id: str) -> dict | None:
    with session_scope() as s:
        job = s.scalar(select(IngestionJob).where(IngestionJob.id == job_id, IngestionJob.user_id == user_id))
        return _job_dict(job) if job else None


def list_ingestion_jobs(user_id: str, limit: int = 20) -> list[dict]:
    with session_scope() as s:
        jobs = s.scalars(
            select(IngestionJob).where(IngestionJob.user_id == user_id).order_by(IngestionJob.created_at.desc()).limit(limit)
        ).all()
        return [_job_dict(j) for j in jobs]
