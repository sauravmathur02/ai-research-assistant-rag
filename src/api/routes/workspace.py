"""Sessions, knowledge-base search, SQL explorer, and per-user analytics."""

from fastapi import APIRouter, HTTPException

from src.api.deps import CurrentUser, UserApiKey
from src.api.routes.query import charge_daily_query
from src.api.schemas import FeedbackRequest, SearchRequest, SessionCreateRequest, SessionRenameRequest, SqlRequest
from src.config import get_settings
from src.llm import use_api_key
from src.quotas import MINUTE, hit_sliding
from src.search import search_knowledge_base, web_search
from src.sql_agent import execute_read_only_sql, get_sql_schema_summary, run_text_to_sql
from src.sql_store import (
    create_session,
    delete_session,
    get_analytics_summary,
    get_session,
    get_session_messages,
    list_datasets,
    list_sessions,
    rename_session,
    set_message_feedback,
)

router = APIRouter(prefix="/api", tags=["workspace"])


@router.get("/sessions")
def get_sessions(principal: CurrentUser) -> dict:
    return {"sessions": list_sessions(principal.user_id)}


@router.post("/sessions")
def new_session(body: SessionCreateRequest, principal: CurrentUser) -> dict:
    return {"session": create_session(principal.user_id, title=body.title)}


@router.get("/sessions/{session_id}")
def read_session(session_id: str, principal: CurrentUser) -> dict:
    sess = get_session(principal.user_id, session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"session": sess, "messages": get_session_messages(principal.user_id, session_id)}


@router.patch("/sessions/{session_id}")
def update_session(session_id: str, body: SessionRenameRequest, principal: CurrentUser) -> dict:
    sess = rename_session(principal.user_id, session_id, body.title)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"session": sess}


@router.post("/messages/{message_id}/feedback")
def message_feedback(message_id: int, body: FeedbackRequest, principal: CurrentUser) -> dict:
    if not set_message_feedback(principal.user_id, message_id, body.value, reason=body.reason):
        raise HTTPException(status_code=404, detail="Message not found.")
    return {"ok": True, "feedback": body.value or None, "reason": body.reason if body.value == -1 else None}


@router.delete("/sessions/{session_id}")
def remove_session(session_id: str, principal: CurrentUser) -> dict:
    if not delete_session(principal.user_id, session_id):
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"sessions": list_sessions(principal.user_id)}


@router.post("/search")
def search_docs(body: SearchRequest, principal: CurrentUser) -> dict:
    kb_res = search_knowledge_base(
        principal.user_id,
        query=body.query,
        mode=body.mode,
        source_filter=body.source_filter,
        top_k=body.top_k,
        min_similarity=body.min_similarity,
    )
    web_res = web_search(body.query, max_results=5) if body.include_web else None
    return {
        **kb_res,
        "web_results": web_res.get("results", []) if web_res else [],
        "web_error": web_res.get("error") if web_res else None,
        "web_latency": web_res.get("latency", 0.0) if web_res else 0.0,
    }


@router.get("/sql/schema")
def sql_schema(principal: CurrentUser) -> dict:
    return {"schema": get_sql_schema_summary(principal.user_id), "datasets": list_datasets(principal.user_id)}


@router.post("/sql")
def run_sql(body: SqlRequest, principal: CurrentUser, api_key: UserApiKey) -> dict:
    if body.sql and body.sql.strip():
        settings = get_settings()
        hit_sliding(f"rpm:{principal.user_id}", MINUTE, settings.requests_per_minute, kind="rate_limit")
        result = execute_read_only_sql(principal.user_id, body.sql)
        result["mode"] = "direct"
        return result
    if body.question and body.question.strip():
        charge_daily_query(principal, api_key)
        with use_api_key(api_key):
            return run_text_to_sql(principal.user_id, body.question.strip())
    raise HTTPException(status_code=422, detail="Provide either a natural-language 'question' or a read-only 'sql' query.")


@router.get("/analytics/history")
def analytics_history(principal: CurrentUser) -> dict:
    return get_analytics_summary(principal.user_id)
