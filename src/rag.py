import logging
import os
import re
import time
from src.embedding import create_embeddings
from src.vector_store import search, get_uploaded_documents, get_distance_metric
from src.llm import (
    generate_answer,
    rephrase_query,
    analyze_query_routing,
    detect_comparison_intent,
    has_comparison_keywords,
)

logger = logging.getLogger("AI-Research-Assistant.RAG")


def compute_keyword_overlap(query: str, text: str) -> float:
    """Compute fraction of non-stopword query tokens present in text."""
    stop_words = {
        "what", "is", "are", "the", "a", "an", "and", "or", "in", "on", "at",
        "to", "for", "with", "of", "about", "its", "it", "my", "your", "his",
        "her", "their", "this", "that", "these", "those", "how", "why", "where",
        "who", "when", "which", "compare", "difference", "between",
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
    if metric == "cosine":
        similarity = 1.0 - distance
    elif metric == "ip":
        similarity = 1.0 - distance
    else:
        similarity = 1.0 - (distance / 2.0)
    return max(0.0, min(1.0, similarity))


def retrieve_relevant_chunks(
    standalone_question: str,
    targeted_docs: list[str] | None = None,
    comparison_mode: bool = False,
) -> tuple[list[dict], float]:
    """Retrieve and hybrid-rerank relevant document chunks from ChromaDB."""
    targeted = targeted_docs or []
    start_retrieval = time.perf_counter()
    query_embedding = create_embeddings([standalone_question])[0]
    distance_metric = get_distance_metric()

    retrieved_docs = []
    retrieved_metadatas = []
    retrieved_distances = []

    k_total = 20 if comparison_mode else 10

    if len(targeted) > 1:
        k_per_doc = max(5 if comparison_mode else 3, k_total // len(targeted))
        logger.info(f"Partitioned search active. Fetching {k_per_doc} chunks per targeted document: {targeted}")

        for doc in targeted:
            try:
                res = search(query_embedding, k=k_per_doc, targeted_docs=[doc])
                if res.get("documents") and res["documents"][0]:
                    retrieved_docs.extend(res["documents"][0])
                    retrieved_metadatas.extend(res["metadatas"][0])
                    retrieved_distances.extend(res["distances"][0])
            except Exception as e:
                logger.error(f"Error querying ChromaDB for document '{doc}': {e}")
    else:
        results = search(query_embedding, k=k_total, targeted_docs=targeted)
        retrieved_docs = results["documents"][0] if results.get("documents") else []
        retrieved_metadatas = results["metadatas"][0] if results.get("metadatas") else []
        retrieved_distances = results["distances"][0] if results.get("distances") else []

    retrieval_time = time.perf_counter() - start_retrieval

    candidates = []
    seen_chunk_keys = set()

    for i, (doc, meta) in enumerate(zip(retrieved_docs, retrieved_metadatas)):
        meta = meta or {}
        source_name = meta.get("source", "Unknown Document")
        chunk_idx = meta.get("chunk_index", 0)
        chunk_key = (source_name, chunk_idx)
        if chunk_key in seen_chunk_keys:
            continue
        seen_chunk_keys.add(chunk_key)

        distance = retrieved_distances[i] if i < len(retrieved_distances) else None
        similarity = _distance_to_similarity(distance, distance_metric)
        keyword_score = compute_keyword_overlap(standalone_question, doc)

        alpha = 0.4
        combined_score = similarity * (1.0 - alpha) + keyword_score * alpha

        candidates.append({
            "source": source_name,
            "chunk_index": chunk_idx,
            "content": doc,
            "similarity": int(similarity * 100),
            "combined_score": combined_score,
        })

    candidates.sort(key=lambda x: x["combined_score"], reverse=True)
    context_limit = 8 if comparison_mode else 5

    if comparison_mode and targeted:
        top_candidates = []
        for doc_name in targeted:
            best_cand = None
            for cand in candidates:
                if cand["source"] == doc_name:
                    if best_cand is None or cand["combined_score"] > best_cand["combined_score"]:
                        best_cand = cand
            if best_cand:
                top_candidates.append(best_cand)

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


def ask_question(question: str, chat_history=None, force_comparison: bool = False):
    """Run query rewriting, hybrid retrieval, reranking, and grounded answer generation."""
    history = chat_history or []

    uploaded_docs = get_uploaded_documents()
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
    chunks_per_doc = {}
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
