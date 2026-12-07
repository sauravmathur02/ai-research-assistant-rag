import logging
import os
import re
import time
from dotenv import load_dotenv
import google.generativeai as genai
from google.api_core.exceptions import ResourceExhausted

load_dotenv()

logger = logging.getLogger("AI-Research-Assistant.LLM")

MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-2.5-flash-lite")

_PLACEHOLDER_VALUES = {
    "your_gemini_api_key_here",
    "your_api_key",
    "your_key",
    "changeme",
    "none",
    "null",
}

COMPARISON_KEYWORDS = {
    "compare",
    "comparison",
    "contrast",
    "differ",
    "difference",
    "differences",
    "different",
    "relate",
    "relationship",
    "relationships",
    "similar",
    "similarities",
    "similarity",
    "versus",
    "vs",
}

COMPARISON_PHRASES = (
    "different from",
    "relate to",
    "relates to",
    "in contrast",
    "as opposed to",
    "match up",
    "comparison of",
    "pros and cons",
)


def get_api_key() -> str:
    """Return the configured Gemini API key, ignoring unset or placeholder values."""
    raw = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or ""
    key = raw.strip()
    if not key or key.lower() in _PLACEHOLDER_VALUES or key.lower().startswith("your_"):
        return ""
    return key


def is_api_configured() -> bool:
    """Return True when a non-placeholder Gemini API key is available."""
    return bool(get_api_key())


_configured_key = get_api_key()
if _configured_key:
    genai.configure(api_key=_configured_key)

model = genai.GenerativeModel(MODEL_NAME)


def _ensure_configured():
    global _configured_key
    key = get_api_key()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")
    if key != _configured_key:
        genai.configure(api_key=key)
        _configured_key = key


def _extract_response_text(response) -> str:
    text = getattr(response, "text", None)
    if text is None:
        raise ValueError("Gemini returned an empty response.")
    return text


def generate_content_with_retry(prompt: str):
    """Call Gemini with exponential backoff on ResourceExhausted errors."""
    _ensure_configured()

    max_retries = 3
    delay = 2.0

    for attempt in range(max_retries):
        try:
            return model.generate_content(prompt)
        except ResourceExhausted as e:
            logger.warning(
                f"Gemini API ResourceExhausted (rate-limit/quota) on attempt {attempt + 1}/{max_retries}. "
                f"Retrying in {delay} seconds..."
            )
            if attempt == max_retries - 1:
                logger.error("Gemini API rate-limit retry attempts exhausted.")
                raise e
            time.sleep(delay)
            delay *= 2.0


def has_comparison_keywords(question: str) -> bool:
    """Return True if the question matches deterministic comparison keywords or phrases."""
    q_low = question.lower()
    tokens = set(re.findall(r"\b\w+\b", q_low))
    if tokens.intersection(COMPARISON_KEYWORDS):
        return True
    return any(phrase in q_low for phrase in COMPARISON_PHRASES)


def detect_comparison_intent(question: str, use_llm: bool = True) -> bool:
    """Detect whether a question intends cross-document or multi-entity comparison."""
    if has_comparison_keywords(question):
        return True

    if not use_llm or not is_api_configured():
        return False

    try:
        prompt = f"""Analyze the user's question and determine if it has a comparison intent (i.e. the user is asking to compare, contrast, find differences/similarities, check relationships, or map concepts between different entities, files, terms, or technologies).

User Question: "{question}"

Return ONLY "YES" if it has comparison intent, or "NO" if it does not. Do not include any other text.

Output:"""
        response = generate_content_with_retry(prompt)
        return _extract_response_text(response).strip().upper() == "YES"
    except Exception as e:
        logger.warning(f"Failed semantic comparison check: {e}")
        return False


def generate_answer(question: str, context: str, comparison_mode: bool = False) -> str:
    """Generate a grounded, cited answer from retrieved context segments."""
    comparison_instruction = ""
    if comparison_mode:
        comparison_instruction = (
            "\nIMPORTANT: The user has explicit comparison intent. You MUST construct a structured "
            "Markdown table summarizing the differences, similarities, and relationships across the "
            "documents. Use clear row and column headers corresponding to each file's content."
        )

    prompt = f"""You are a professional research assistant. Answer the user's question using ONLY the provided text segments.{comparison_instruction}

For every fact or piece of information you mention, you MUST cite the source document name and chunk number by using square brackets, e.g., [Source: filename.docx (Chunk 3)].

Strict Guidelines:
1. Base your answer strictly on the provided Context. Do NOT use any outside knowledge, assumptions, or extrapolate.
2. If the context does not contain the answer, state clearly: "I cannot find the answer to this question in the uploaded documents." Do not try to make up an answer.
3. Be detailed, structured, and comprehensive in your response if the context provides sufficient details.
4. Always attribute information to its specific source.
5. When comparing terms, skills, technologies, or concepts across multiple files, construct a structured Markdown table summarizing the differences and similarities. Use clear row/column headers corresponding to each file's content.

Context Segments:
{context}

Question:
{question}

Answer:"""

    response = generate_content_with_retry(prompt)
    return _extract_response_text(response)


def rephrase_query(question: str, chat_history: list | None) -> str:
    """Resolve conversational follow-ups into a standalone query using the last 3 turns."""
    if not chat_history or not is_api_configured():
        return question

    history_str = ""
    for chat in chat_history[-3:]:
        history_str += f"User: {chat['question']}\nAssistant: {chat['answer']}\n"

    prompt = f"""Given the following conversation history and a follow-up question, rephrase the follow-up question to be a standalone question that can be answered independently of the history (e.g., by resolving pronouns like "it", "its", "their", "they", "that", etc., back to the entities referenced).

Do NOT answer the question, and do NOT add any new info. Just return the standalone rephrased question. If the follow-up question is already self-contained, return it exactly as is.

Conversation History:
{history_str}
Follow-up Question: {question}

Standalone Question:"""

    response = generate_content_with_retry(prompt)
    rephrased = _extract_response_text(response).strip()
    return rephrased or question


def analyze_query_routing(question: str, document_list: list[str]) -> list[str]:
    """Use Gemini to identify which specific uploaded documents a query targets."""
    if not document_list or len(document_list) <= 1 or not is_api_configured():
        return []

    document_names_str = ", ".join([f'"{doc}"' for doc in document_list])

    prompt = f"""You are a query router for a multi-document research assistant.
Given the list of uploaded documents and the user's question, determine if the question is specifically targeting one or more of these documents.

Available Documents:
[{document_names_str}]

User Question:
"{question}"

Instructions:
1. Identify if the user's question specifically references or targets one or more of the available documents (either by name, acronym, file extension, or semantic reference like "my resume", "the research paper", "Satyam case study", etc.).
2. Return ONLY a comma-separated list of the matching document names from the list.
3. If the question is general, asks for comparisons across all documents, or does not specify a document, return "ALL".
4. Do NOT include any code block, markdown, formatting, or extra text. Just return the comma-separated names or "ALL".

Output:"""

    response = generate_content_with_retry(prompt)
    raw_output = _extract_response_text(response).strip().strip("`").strip()

    if not raw_output or raw_output.upper() == "ALL":
        return []

    returned_items = [item.strip().strip("\"'") for item in raw_output.split(",") if item.strip()]
    if any(item.upper() == "ALL" for item in returned_items):
        return []

    doc_by_lower = {doc.lower(): doc for doc in document_list}
    targeted_docs = []
    for item in returned_items:
        matched = doc_by_lower.get(item.lower())
        if matched and matched not in targeted_docs:
            targeted_docs.append(matched)

    return targeted_docs
