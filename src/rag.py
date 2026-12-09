import logging
import os
import re
import time

from src.config import get_settings
from src.embedding import create_embeddings, rerank_scores
from src.llm import (
    analyze_query_routing,
    detect_comparison_intent,
    generate_answer,
    has_comparison_keywords,
    rephrase_query,
)
from src.observability import RETRIEVAL_LATENCY
from src.vector_store import get_distance_metric, get_uploaded_documents, hybrid_search_rrf

logger = logging.getLogger("ara.rag")


def compute_keyword_overlap(query: str, text: str) -> float:
    """Compute fraction of non-stopword query tokens present in text."""
    stop_words = {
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

    query_tokens = set(re.findall(r"\b\w+\b", query.lower())) - stop_words
    text_tokens = set(re.findall(r"\b\w+\b", text.lower()))

    if not query_tokens:
        return 0.0

    overlap = len(query_tokens.intersection(text_tokens))
    return overlap / len(query_tokens)


def _doc_mentioned_in_query(doc: str, question_lower: str) -> bool:
    """Check whether doc filename or stem is explicitly referenced using word boundaries."""
    doc_lower = doc.lower()
    base_name = os.path.splitext(doc_lower)[0]
    variants = {doc_lower, base_name}
    normalized = re.sub(r"[_\-]+", " ", base_name).strip()
    if normalized:
        variants.add(normalized)

    for variant in variants:
        if not variant:
            continue
        pattern = rf"(?<!\w){re.escape(variant)}(?!\w)"
        if re.search(pattern, question_lower):
            return True
    return False


def extract_targeted_documents(question: str, document_list: list[str]) -> list[str]:
    """Identify specific documents referenced by the query via boundary matching or LLM routing."""
    if not document_list:
        return []

    question_lower = question.lower()
    targeted = [doc for doc in document_list if _doc_mentioned_in_query(doc, question_lower)]

    if targeted:
        return targeted

    if len(document_list) <= 1:
        return []

    try:
        return analyze_query_routing(question, document_list)
    except Exception as e:
        logger.warning(f"Semantic query routing failed: {e}. Searching all documents.")
        return []


def _distance_to_similarity(distance: float | None, metric: str) -> float:
    """Convert ChromaDB distance to a [0, 1] similarity score based on the collection metric."""
    if distance is None:
        return 0.0
    if metric == "cosine" or metric == "ip":
        similarity = 1.0 - distance
    else:
        similarity = 1.0 - (distance / 2.0)
    return max(0.0, min(1.0, similarity))


def retrieve_relevant_chunks(
    user_id: str,
    standalone_question: str,
    targeted_docs: list[str] | None = None,
    comparison_mode: bool = False,
) -> tuple[list[dict], float]:
    """Retrieve tenant chunks via RRF (dense pgvector + Postgres FTS) [+ optional cross-encoder]."""
    targeted = targeted_docs or []
    start_retrieval = time.perf_counter()
    query_embedding = create_embeddings([standalone_question])[0]
    query_terms = [t for t in re.findall(r"\b\w+\b", standalone_question.lower()) if len(t) > 2]
    distance_metric = get_distance_metric()
    k_total = 20 if comparison_mode else 12

    hits: list[dict] = []
    if len(targeted) > 1:
        # Partitioned search guarantees every targeted document contributes candidates.
        k_per_doc = max(5 if comparison_mode else 3, k_total // len(targeted))
        for doc in targeted:
            try:
                hits.extend(hybrid_search_rrf(user_id, query_embedding, query_terms, k=k_per_doc, targeted_docs=[doc]))
            except Exception as e:
                logger.error("Hybrid search failed for document '%s': %s", doc, e)
    else:
        hits = hybrid_search_rrf(user_id, query_embedding, query_terms, k=k_total, targeted_docs=targeted)

    max_rrf = max((h.get("rrf_score", 0.0) for h in hits), default=1.0) or 1.0
    candidates = []
    seen_chunk_keys = set()
    for hit in hits:
        chunk_key = (hit["source"], hit["chunk_index"])
        if chunk_key in seen_chunk_keys:
            continue
        seen_chunk_keys.add(chunk_key)
        similarity = _distance_to_similarity(hit.get("distance"), distance_metric) if hit.get("distance") is not None else 0.0
        keyword_score = compute_keyword_overlap(standalone_question, hit["content"])
        rrf_norm = float(hit.get("rrf_score", 0.0)) / max_rrf
        combined = 0.50 * rrf_norm + 0.30 * similarity + 0.20 * keyword_score
        candidates.append(
            {
                "source": hit["source"],
                "chunk_index": hit["chunk_index"],
                "page": hit.get("page"),
                "section": hit.get("section"),
                "content": hit["content"],
                "similarity": int(max(similarity, keyword_score) * 100),
                "keyword_score": round(keyword_score, 3),
                "rrf_score": round(float(hit.get("rrf_score", 0.0)), 5),
                "combined_score": combined,
            }
        )

    if get_settings().reranker_enabled and candidates:
        try:
            scores = rerank_scores(standalone_question, [c["content"] for c in candidates])
            for cand, score in zip(candidates, scores, strict=True):
                cand["rerank_score"] = round(score, 4)
                cand["combined_score"] = 0.7 * score + 0.3 * cand["combined_score"]
        except Exception as e:
            logger.warning("Cross-encoder rerank failed, keeping RRF scores: %s", e)

    retrieval_time = time.perf_counter() - start_retrieval
    RETRIEVAL_LATENCY.labels(mode="rag").observe(retrieval_time)

    candidates.sort(key=lambda x: x["combined_score"], reverse=True)
    context_limit = 8 if comparison_mode else 5

    if comparison_mode and targeted:
        top_candidates = []
        for doc_name in targeted:
            best = max((c for c in candidates if c["source"] == doc_name), key=lambda c: c["combined_score"], default=None)
            if best:
                top_candidates.append(best)
        added_ids = {(c["source"], c["chunk_index"]) for c in top_candidates}
        for cand in candidates:
            if len(top_candidates) >= context_limit:
                break
            cand_id = (cand["source"], cand["chunk_index"])
            if cand_id not in added_ids:
                top_candidates.append(cand)
                added_ids.add(cand_id)
        top_candidates.sort(key=lambda x: x["combined_score"], reverse=True)
    else:
        top_candidates = candidates[:context_limit]

    sources = [
        {
            "source": cand["source"],
            "chunk_index": cand["chunk_index"],
            "content": cand["content"],
            "similarity": cand["similarity"],
            "keyword_score": cand["keyword_score"],
            "rrf_score": cand["rrf_score"],
            **({"page": cand["page"]} if cand.get("page") is not None else {}),
            **({"section": cand["section"]} if cand.get("section") else {}),
            **({"rerank_score": cand["rerank_score"]} if "rerank_score" in cand else {}),
        }
        for cand in top_candidates
    ]
    return sources, retrieval_time


def format_sources_context(sources: list[dict]) -> str:
    """Format source chunk dicts into numbered context segments for LLM prompting."""
    return "\n\n".join(
        f"[Segment {i + 1} | Source: {src['source']} (Chunk {src['chunk_index']})]\n{src['content']}"
        for i, src in enumerate(sources)
    )


def build_offline_fallback(sources: list[dict]) -> str:
    """Compile a deterministic local summary when Gemini is offline or rate-limited."""
    answer = (
        "[Warning] **Gemini API Error (Quota/Rate Limit Exceeded or Offline)**\n\n"
        "I was unable to contact the Gemini API to synthesize an answer. However, "
        "I successfully retrieved the most relevant matching text segments from your "
        "documents locally. Please review the summaries below:\n\n"
    )
    for idx, src in enumerate(sources, start=1):
        excerpt = src["content"][:250].strip() + "..."
        answer += f"**{idx}. From `{src['source']}` (Chunk {src['chunk_index']}, Similarity: {src['similarity']}%):**\n"
        answer += f"> {excerpt}\n\n"
    answer += "\n*For the full text, check the 'Retrieved Sources' panel below.*"
    return answer


def extract_cited_documents(answer: str) -> list[str]:
    """Parse [Source: filename (Chunk N)] citations from a generated answer."""
    try:
        cited_files = re.findall(r"\[Source:\s*([^\]]+?)\s*\(Chunk\s*\d+\)\]", answer)
        return sorted(list(set([f.strip() for f in cited_files if f.strip()])))
    except Exception:
        return []


def ask_question(user_id: str, question: str, chat_history=None, force_comparison: bool = False):
    """Run query rewriting, hybrid retrieval, reranking, and grounded answer generation."""
    history = chat_history or []

    uploaded_docs = get_uploaded_documents(user_id)
    if not uploaded_docs:
        empty_stats = {
            "chunks_per_doc": {},
            "contributing_docs": [],
            "docs_involved_count": 0,
            "comparison_mode": False,
            "fallback_used": False,
        }
        return (
            "No documents are currently indexed in the knowledge base. Please upload and index documents first.",
            [],
            0.0,
            0.0,
            question,
            empty_stats,
        )

    try:
        standalone_question = rephrase_query(question, history)
    except Exception as e:
        logger.warning(f"Rephrasing follow-up query failed: {e}. Falling back to original query.")
        standalone_question = question

    if force_comparison:
        comparison_mode = True
    else:
        try:
            if has_comparison_keywords(standalone_question) or has_comparison_keywords(question):
                comparison_mode = True
            else:
                comparison_mode = detect_comparison_intent(standalone_question, use_llm=True)
        except Exception as e:
            logger.warning(f"Failed to detect comparison intent: {e}")
            comparison_mode = False

    try:
        targeted_docs = extract_targeted_documents(standalone_question, uploaded_docs)
    except Exception as e:
        logger.warning(f"Failed to route query: {e}. Searching all documents.")
        targeted_docs = []

    if comparison_mode and not targeted_docs:
        targeted_docs = uploaded_docs

    sources, retrieval_time = retrieve_relevant_chunks(
        user_id,
        standalone_question,
        targeted_docs=targeted_docs,
        comparison_mode=comparison_mode,
    )
    context = format_sources_context(sources)

    start_generation = time.perf_counter()
    fallback_used = False
    try:
        answer = generate_answer(
            standalone_question,
            context,
            comparison_mode=comparison_mode,
        )
    except Exception as e:
        fallback_used = True
        logger.error(f"Failed to generate answer from Gemini API: {e}. Compiling local fallback response.")
        answer = build_offline_fallback(sources)

    generation_time = time.perf_counter() - start_generation

    contributing_docs = extract_cited_documents(answer)
    chunks_per_doc: dict[str, int] = {}
    for src_item in sources:
        src = src_item["source"]
        chunks_per_doc[src] = chunks_per_doc.get(src, 0) + 1

    retrieval_stats = {
        "chunks_per_doc": chunks_per_doc,
        "contributing_docs": contributing_docs,
        "docs_involved_count": len(chunks_per_doc),
        "comparison_mode": comparison_mode,
        "fallback_used": fallback_used,
    }

    return answer, sources, retrieval_time, generation_time, standalone_question, retrieval_stats
