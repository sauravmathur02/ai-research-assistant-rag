import logging
import os
import chromadb

logger = logging.getLogger("AI-Research-Assistant.VectorStore")

db_path = os.environ.get("CHROMA_DB_PATH", "./chroma_db")
collection_name = os.environ.get("CHROMA_COLLECTION_NAME", "documents")

_clients: dict[str, chromadb.PersistentClient] = {}
client = chromadb.PersistentClient(path=db_path)
_clients[os.path.abspath(db_path)] = client


def _get_db_path() -> str:
    return os.environ.get("CHROMA_DB_PATH", db_path)


def _get_collection_name() -> str:
    return os.environ.get("CHROMA_COLLECTION_NAME", collection_name)


def _get_client() -> chromadb.PersistentClient:
    path = os.path.abspath(_get_db_path())
    if path not in _clients:
        _clients[path] = chromadb.PersistentClient(path=path)
    return _clients[path]


def get_collection():
    """Return or create the configured ChromaDB collection with cosine space."""
    return _get_client().get_or_create_collection(
        name=_get_collection_name(),
        metadata={"hnsw:space": "cosine"},
    )


def get_distance_metric() -> str:
    """Return the HNSW distance metric configured on the active collection."""
    try:
        meta = get_collection().metadata or {}
        return str(meta.get("hnsw:space", "l2")).lower()
    except Exception as exc:
        logger.warning(f"Could not read collection distance metric: {exc}")
        return "l2"


def store_chunks(chunks, embeddings, source_name, content_hash=None):
    """Store document chunks and embeddings, replacing any prior entries for source_name."""
    if not chunks:
        return
    if len(chunks) != len(embeddings):
        raise ValueError("chunks and embeddings must have the same length.")

    coll = get_collection()

    try:
        coll.delete(where={"source": source_name})
    except Exception as exc:
        logger.warning(f"Failed deleting prior chunks for '{source_name}': {exc}")

    ids = [f"{source_name}_chunk_{i}" for i in range(len(chunks))]
    metadatas = []
    for i in range(len(chunks)):
        meta = {"source": source_name, "chunk_index": i}
        if content_hash:
            meta["content_hash"] = content_hash
        metadatas.append(meta)

    coll.add(
        ids=ids,
        documents=chunks,
        embeddings=embeddings,
        metadatas=metadatas,
    )


def find_document_by_hash(content_hash: str) -> str | None:
    """Return the source filename of an existing document with the same content hash, if any."""
    if not content_hash:
        return None
    try:
        coll = get_collection()
        results = coll.get(where={"content_hash": content_hash}, include=["metadatas"])
        metadatas = results.get("metadatas") or []
        for meta in metadatas:
            if meta and meta.get("source"):
                return meta["source"]
    except Exception as exc:
        logger.warning(f"Duplicate hash lookup failed: {exc}")
    return None


def search(query_embedding, k=5, targeted_docs=None):
    """Query ChromaDB for top-k chunks, optionally filtered to targeted_docs."""
    coll = get_collection()
    targeted = targeted_docs or []

    where_filter = None
    if targeted:
        if len(targeted) == 1:
            where_filter = {"source": targeted[0]}
        else:
            where_filter = {"source": {"$in": targeted}}

    try:
        if where_filter:
            available = len(coll.get(where=where_filter, include=[]).get("ids", []))
        else:
            available = coll.count()
    except Exception as exc:
        logger.warning(f"Failed counting collection records before search: {exc}")
        available = 0

    if available == 0:
        return {"ids": [[]], "documents": [[]], "metadatas": [[]], "distances": [[]]}

    n_results = min(max(1, k), available)
    return coll.query(
        query_embeddings=[query_embedding],
        n_results=n_results,
        where=where_filter,
    )


def delete_document(source_name: str):
    """Delete all indexed chunks belonging to source_name."""
    try:
        coll = get_collection()
        coll.delete(where={"source": source_name})
    except Exception as exc:
        logger.warning(f"Failed deleting document '{source_name}': {exc}")


def reset_collection():
    """Delete the active ChromaDB collection."""
    try:
        _get_client().delete_collection(_get_collection_name())
    except Exception as exc:
        logger.warning(f"Failed resetting collection: {exc}")


def get_uploaded_documents():
    """Return sorted list of unique indexed document source names."""
    try:
        coll = get_collection()
        results = coll.get(include=["metadatas"])
        metadatas = results.get("metadatas", [])
        if not metadatas:
            return []
        sources = {meta.get("source") for meta in metadatas if meta and meta.get("source")}
        return sorted(list(sources))
    except Exception as exc:
        logger.warning(f"Failed listing uploaded documents: {exc}")
        return []


def get_document_chunk_counts() -> dict[str, int]:
    """Return a mapping of source document name to indexed chunk count."""
    try:
        coll = get_collection()
        results = coll.get(include=["metadatas"])
        metadatas = results.get("metadatas", []) or []
        counts: dict[str, int] = {}
        for meta in metadatas:
            if meta and meta.get("source"):
                src = meta["source"]
                counts[src] = counts.get(src, 0) + 1
        return dict(sorted(counts.items()))
    except Exception as exc:
        logger.warning(f"Failed computing document chunk counts: {exc}")
        return {}


def get_stored_chunks_count():
    """Return total number of chunks stored in the active collection."""
    try:
        return get_collection().count()
    except Exception as exc:
        logger.warning(f"Failed counting stored chunks: {exc}")
        return 0
