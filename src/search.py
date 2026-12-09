import logging
import re
import time

from ddgs import DDGS

from src.config import get_settings
from src.embedding import create_embeddings, rerank_scores
from src.observability import RETRIEVAL_LATENCY
from src.rag import _distance_to_similarity, compute_keyword_overlap
from src.vector_store import get_distance_metric, hybrid_search_rrf, keyword_candidates, search

logger = logging.getLogger("ara.search")

_STOP_WORDS = {
    "what",
    "is",
    "are",
    "the",
    "a",
    "an",
    "and",
    "or",
    "in",
    "on",
    "at",
    "to",
    "for",
    "with",
    "of",
    "about",
    "its",
    "it",
    "my",
    "your",
    "his",
    "her",
    "their",
    "this",
    "that",
    "these",
    "those",
    "how",
    "why",
    "where",
    "who",
    "when",
    "which",
    "compare",
    "difference",
    "between",
}


def extract_query_terms(query: str) -> list[str]:
    """Return ordered unique meaningful search tokens for highlighting and full-text search."""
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
    user_id: str,
    query: str,
    mode: str = "hybrid",
    source_filter: list[str] | None = None,
    top_k: int = 10,
    min_similarity: int = 0,
) -> dict:
    """Search indexed document chunks directly (hybrid RRF + optional reranking, semantic, or keyword)."""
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
        q_low = clean_query.lower()
        for hit in keyword_candidates(user_id, query_terms or [clean_query], targeted_docs=targeted):
            doc = hit["content"]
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
                    "source": hit.get("source", "Unknown Document"),
                    "chunk_index": hit.get("chunk_index", 0),
                    "page": hit.get("page"),
                    "section": hit.get("section"),
                    "content": doc,
                    "similarity": sim_pct,
                    "keyword_score": round(kw_score, 3),
                    "combined_score": round(score, 4),
                    "matched_terms": _matched_terms(query_terms, doc),
                }
            )
        candidates.sort(key=lambda c: c["combined_score"], reverse=True)
        results = candidates[:top_k]
    elif normalized_mode == "semantic":
        query_embedding = create_embeddings([clean_query])[0]
        metric = get_distance_metric()
        fetch_k = max(top_k * 2, 20)
        for hit in search(user_id, query_embedding, k=fetch_k, targeted_docs=targeted):
            doc = hit["content"]
            sem_sim = _distance_to_similarity(hit.get("distance"), metric)
            kw_score = compute_keyword_overlap(clean_query, doc)
            sim_pct = int(sem_sim * 100)
            if sim_pct < min_similarity:
                continue
            candidates.append(
                {
                    "source": hit.get("source", "Unknown Document"),
                    "chunk_index": hit.get("chunk_index", 0),
                    "page": hit.get("page"),
                    "section": hit.get("section"),
                    "content": doc,
                    "similarity": sim_pct,
                    "keyword_score": round(kw_score, 3),
                    "combined_score": round(sem_sim, 4),
                    "matched_terms": _matched_terms(query_terms, doc),
                }
            )
        candidates.sort(key=lambda c: c["combined_score"], reverse=True)
        results = candidates[:top_k]
    else:
        query_embedding = create_embeddings([clean_query])[0]
        metric = get_distance_metric()
        fetch_k = max(top_k * 2, 20)
        raw_hits = hybrid_search_rrf(
            user_id,
            query_embedding,
            query_terms or [clean_query],
            k=fetch_k,
            targeted_docs=targeted,
        )
        max_rrf = max((h["rrf_score"] for h in raw_hits), default=1.0) or 1.0
        for hit in raw_hits:
            doc = hit["content"]
            sem_sim = _distance_to_similarity(hit.get("distance"), metric) if hit.get("distance") is not None else 0.0
            kw_score = compute_keyword_overlap(clean_query, doc)
            rrf_norm = hit["rrf_score"] / max_rrf
            combined = 0.55 * rrf_norm + 0.30 * sem_sim + 0.15 * kw_score
            sim_pct = int(max(sem_sim, kw_score) * 100)
            if sim_pct < min_similarity:
                continue
            candidates.append(
                {
                    "source": hit.get("source", "Unknown Document"),
                    "chunk_index": hit.get("chunk_index", 0),
                    "page": hit.get("page"),
                    "section": hit.get("section"),
                    "content": doc,
                    "similarity": sim_pct,
                    "keyword_score": round(kw_score, 3),
                    "rrf_score": round(hit["rrf_score"], 5),
                    "combined_score": round(combined, 4),
                    "matched_terms": _matched_terms(query_terms, doc),
                }
            )
        if get_settings().reranker_enabled and candidates:
            try:
                rerank_slice = candidates[: min(len(candidates), max(top_k * 2, 12))]
                scores = rerank_scores(clean_query, [c["content"] for c in rerank_slice])
                for cand, score in zip(rerank_slice, scores, strict=True):
                    cand["rerank_score"] = round(score, 4)
                    cand["combined_score"] = round(0.7 * score + 0.3 * cand["combined_score"], 4)
            except Exception as exc:
                logger.warning("Search cross-encoder rerank failed: %s", exc)
        candidates.sort(key=lambda c: c["combined_score"], reverse=True)
        results = candidates[:top_k]

    retrieval_time = time.perf_counter() - start
    RETRIEVAL_LATENCY.labels(mode=normalized_mode).observe(retrieval_time)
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
