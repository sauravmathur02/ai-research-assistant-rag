import logging
import re
import time
from ddgs import DDGS

from src.embedding import create_embeddings
from src.rag import _distance_to_similarity, compute_keyword_overlap
from src.vector_store import get_collection, get_distance_metric, search

logger = logging.getLogger("AI-Research-Assistant.Search")

_STOP_WORDS = {
    "what", "is", "are", "the", "a", "an", "and", "or", "in", "on", "at",
    "to", "for", "with", "of", "about", "its", "it", "my", "your", "his",
    "her", "their", "this", "that", "these", "those", "how", "why", "where",
    "who", "when", "which", "compare", "difference", "between",
}


def extract_query_terms(query: str) -> list[str]:
    """Return ordered unique meaningful search tokens for highlighting."""
    tokens = re.findall(r"\b\w+\b", query.lower())
    seen: set[str] = set()
    ordered: list[str] = []
    for tok in tokens:
        if tok not in _STOP_WORDS and tok not in seen:
            seen.add(tok)
            ordered.append(tok)
    return ordered


def _matched_terms(terms: list[str], content: str) -> list[str]:
    content_tokens = set(re.findall(r"\b\w+\b", content.lower()))
    return [t for t in terms if t in content_tokens]


def search_knowledge_base(
    query: str,
    mode: str = "hybrid",
    source_filter: list[str] | None = None,
    top_k: int = 10,
    min_similarity: int = 0,
) -> dict:
    """Search indexed document chunks directly without LLM generation."""
    clean_query = query.strip()
    query_terms = extract_query_terms(clean_query)
    if not clean_query:
        return {
            "results": [],
            "total": 0,
            "retrieval_time": 0.0,
            "mode": mode,
            "query_terms": [],
        }

    start = time.perf_counter()
    normalized_mode = mode if mode in {"hybrid", "semantic", "keyword"} else "hybrid"
    targeted = [s for s in (source_filter or []) if s]
    candidates = []

    if normalized_mode == "keyword":
        coll = get_collection()
        where_filter = None
        if targeted:
            where_filter = {"source": targeted[0]} if len(targeted) == 1 else {"source": {"$in": targeted}}

        raw = coll.get(where=where_filter, include=["documents", "metadatas"])
        docs = raw.get("documents") or []
        metas = raw.get("metadatas") or []
        q_low = clean_query.lower()

        for doc, meta in zip(docs, metas):
            meta = meta or {}
            kw_score = compute_keyword_overlap(clean_query, doc)
            phrase_bonus = 0.25 if q_low in doc.lower() else 0.0
            score = min(1.0, kw_score + phrase_bonus)
            if kw_score <= 0 and phrase_bonus == 0:
                continue
            sim_pct = int(score * 100)
            if sim_pct < min_similarity:
                continue
            candidates.append(
                {
                    "source": meta.get("source", "Unknown Document"),
                    "chunk_index": meta.get("chunk_index", 0),
                    "content": doc,
                    "similarity": sim_pct,
                    "keyword_score": round(kw_score, 3),
                    "combined_score": round(score, 4),
                    "matched_terms": _matched_terms(query_terms, doc),
                }
            )
        candidates.sort(key=lambda c: c["combined_score"], reverse=True)
        results = candidates[:top_k]
    else:
        query_embedding = create_embeddings([clean_query])[0]
        metric = get_distance_metric()
        fetch_k = max(top_k * 2, 20)
        raw = search(query_embedding, k=fetch_k, targeted_docs=targeted)
        docs = raw["documents"][0] if raw.get("documents") else []
        metas = raw["metadatas"][0] if raw.get("metadatas") else []
        dists = raw["distances"][0] if raw.get("distances") else []

        for i, (doc, meta) in enumerate(zip(docs, metas)):
            meta = meta or {}
            dist = dists[i] if i < len(dists) else None
            sem_sim = _distance_to_similarity(dist, metric)
            kw_score = compute_keyword_overlap(clean_query, doc)
            combined = sem_sim if normalized_mode == "semantic" else (sem_sim * 0.6 + kw_score * 0.4)
            sim_pct = int(sem_sim * 100)
            if sim_pct < min_similarity:
                continue
            candidates.append(
                {
                    "source": meta.get("source", "Unknown Document"),
                    "chunk_index": meta.get("chunk_index", 0),
                    "content": doc,
                    "similarity": sim_pct,
                    "keyword_score": round(kw_score, 3),
                    "combined_score": round(combined, 4),
                    "matched_terms": _matched_terms(query_terms, doc),
                }
            )
        candidates.sort(key=lambda c: c["combined_score"], reverse=True)
        results = candidates[:top_k]

    retrieval_time = time.perf_counter() - start
    return {
        "results": results,
        "total": len(results),
        "retrieval_time": round(retrieval_time, 4),
        "mode": normalized_mode,
        "query_terms": query_terms,
    }


def web_search(query: str, max_results: int = 5) -> dict:
    """Run a live DuckDuckGo web search safely and return normalized result dicts."""
    clean_query = query.strip()
    if not clean_query:
        return {"results": [], "latency": 0.0, "error": "Empty query."}

    start = time.perf_counter()
    try:
        raw_results = DDGS(timeout=10).text(clean_query, max_results=max_results) or []
        normalized = []
        for item in raw_results:
            normalized.append(
                {
                    "title": str(item.get("title") or "Web Result"),
                    "url": str(item.get("href") or item.get("url") or ""),
                    "snippet": str(item.get("body") or item.get("snippet") or ""),
                }
            )
        return {
            "results": normalized,
            "latency": round(time.perf_counter() - start, 4),
            "error": None,
        }
    except Exception as exc:
        logger.warning(f"Web search failed for '{clean_query}': {exc}")
        return {
            "results": [],
            "latency": round(time.perf_counter() - start, 4),
            "error": str(exc),
        }
