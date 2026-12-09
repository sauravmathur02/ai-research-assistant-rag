"""Question answering: JSON endpoint and Server-Sent Events streaming endpoint."""

import asyncio
from collections.abc import AsyncIterator
import contextvars
import json
import logging
import threading

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from src.agents import run_multi_agent_query, stream_multi_agent_query
from src.api.deps import CurrentUser, UserApiKey
from src.api.schemas import QueryRequest
from src.auth import Principal
from src.config import get_settings
from src.llm import LLMQuotaError, use_api_key
from src.observability import track_query_usage
from src.quotas import DAY, MINUTE, hit, hit_sliding
from src.rag import ask_question
from src.sql_store import save_chat_turn

router = APIRouter(prefix="/api", tags=["query"])
logger = logging.getLogger("ara.api.query")
_SENTINEL = object()
HEARTBEAT_SECONDS = 15.0


def charge_daily_query(principal: Principal, api_key: str | None) -> None:
    """Sliding-window RPM guard plus daily question quota (BYO-key exempt from daily quota)."""
    settings = get_settings()
    hit_sliding(
        f"rpm:{principal.user_id}",
        MINUTE,
        settings.requests_per_minute,
        kind="rate_limit",
        message=f"Rate limit exceeded ({settings.requests_per_minute} requests per minute).",
    )
    if api_key:
        return
    limit = settings.guest_daily_queries if principal.is_guest else settings.user_daily_queries
    hint = " Add your own free Gemini API key in Settings to keep going." if settings.allow_user_api_keys else ""
    hit(f"q:{principal.user_id}", DAY, limit, kind="daily_queries", message=f"Daily question limit ({limit}) reached.{hint}")


def _single_pass(principal: Principal, req: QueryRequest, history: list[dict]) -> dict:
    with track_query_usage() as usage:
        answer, sources, ret_t, gen_t, standalone, stats = ask_question(
            principal.user_id, req.question, chat_history=history, force_comparison=req.force_comparison
        )
    stats = {
        **(stats or {}),
        "input_tokens": int(usage.get("input_tokens", 0)),
        "output_tokens": int(usage.get("output_tokens", 0)),
        "estimated_cost_usd": round(float(usage.get("estimated_cost_usd", 0.0)), 6),
    }
    return {
        "answer": answer,
        "sources": sources,
        "retrieval_time": ret_t,
        "generation_time": gen_t,
        "total_response_time": ret_t + gen_t,
        "standalone_query": standalone,
        "plan_steps": [],
        "agent_trace": [],
        "sql_result": None,
        "web_results": [],
        "stats": stats,
    }


def _persist(principal: Principal, req: QueryRequest, out: dict) -> dict:
    message_id = None
    if req.session_id:
        message_id = save_chat_turn(
            user_id=principal.user_id,
            session_id=req.session_id,
            question=req.question,
            answer=out["answer"],
            standalone_query=out.get("standalone_query"),
            sources=out.get("sources"),
            stats=out.get("stats"),
            agent_trace=out.get("agent_trace"),
            plan_steps=out.get("plan_steps"),
            sql_result=out.get("sql_result"),
            web_results=out.get("web_results"),
            retrieval_time=out.get("retrieval_time", 0.0),
            generation_time=out.get("generation_time", 0.0),
        )
        if message_id is None:
            raise HTTPException(status_code=404, detail="Session not found.")
    out["session_id"] = req.session_id
    out["message_id"] = message_id
    return out


def _run_query(principal: Principal, req: QueryRequest, api_key: str | None) -> dict:
    charge_daily_query(principal, api_key)
    history = [{"question": h.question, "answer": h.answer} for h in req.chat_history]
    with use_api_key(api_key):
        if req.use_multi_agent:
            out = run_multi_agent_query(
                principal.user_id,
                req.question,
                chat_history=history,
                force_comparison=req.force_comparison,
                enable_web_search=req.enable_web_search,
            )
        else:
            out = _single_pass(principal, req, history)
    return _persist(principal, req, out)


@router.post("/query")
def query(req: QueryRequest, principal: CurrentUser, api_key: UserApiKey) -> dict:
    try:
        return _run_query(principal, req, api_key)
    except LLMQuotaError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc


def _sse(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/query/stream")
async def query_stream(req: QueryRequest, principal: CurrentUser, api_key: UserApiKey) -> StreamingResponse:
    """Stream agent progress and answer tokens as Server-Sent Events.

    Events: ``step`` (an agent finished), ``token`` (answer text delta), ``reset``/``replace``
    (answer restarted or replaced by fallback), ``final`` (full response), ``error``.
    """
    await run_in_threadpool(charge_daily_query, principal, api_key)
    history = [{"question": h.question, "answer": h.answer} for h in req.chat_history]
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    cancelled = threading.Event()

    def emit(item: object) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, item)

    def worker() -> None:
        try:
            with use_api_key(api_key):
                for event in stream_multi_agent_query(
                    principal.user_id,
                    req.question,
                    chat_history=history,
                    force_comparison=req.force_comparison,
                    enable_web_search=req.enable_web_search,
                ):
                    if cancelled.is_set():
                        return
                    if event.get("type") == "final":
                        event = {"type": "final", "data": _persist(principal, req, event["data"])}
                    emit(event)
        except LLMQuotaError as exc:
            emit({"type": "error", "status": 429, "detail": str(exc)})
        except HTTPException as exc:
            emit({"type": "error", "status": exc.status_code, "detail": exc.detail})
        except Exception:
            logger.exception("Streaming query failed")
            emit({"type": "error", "status": 500, "detail": "Query failed. Please retry."})
        finally:
            emit(_SENTINEL)

    ctx = contextvars.copy_context()
    loop.run_in_executor(None, ctx.run, worker)

    async def events() -> AsyncIterator[str]:
        try:
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
                except TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                if item is _SENTINEL:
                    break
                assert isinstance(item, dict)
                yield _sse(str(item.get("type", "message")), item)
        finally:
            cancelled.set()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
