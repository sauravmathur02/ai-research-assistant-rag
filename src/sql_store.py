"""Tenant-scoped persistence for chat sessions, messages, agent traces, datasets, and analytics."""

from datetime import UTC, datetime

from sqlalchemy import delete, func, select

from src.db import affected_rows, session_scope
from src.models import AgentRun, ChatSession, Dataset, Message, WorkspaceDatabase

DEFAULT_SESSION_TITLE = "New Research Session"


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _session_dict(sess: ChatSession, message_count: int | None = None) -> dict:
    out: dict[str, object] = {
        "id": sess.id,
        "title": sess.title,
        "created_at": _iso(sess.created_at),
        "updated_at": _iso(sess.updated_at),
    }
    if message_count is not None:
        out["message_count"] = message_count
    return out


# --- Sessions -----------------------------------------------------------------------
def create_session(user_id: str, title: str = DEFAULT_SESSION_TITLE) -> dict:
    with session_scope() as s:
        sess = ChatSession(user_id=user_id, title=(title.strip() or DEFAULT_SESSION_TITLE)[:120])
        s.add(sess)
        s.flush()
        return _session_dict(sess, 0)


def list_sessions(user_id: str) -> list[dict]:
    with session_scope() as s:
        rows = s.execute(
            select(ChatSession, func.count(Message.id))
            .outerjoin(Message, Message.session_id == ChatSession.id)
            .where(ChatSession.user_id == user_id)
            .group_by(ChatSession.id)
            .order_by(ChatSession.updated_at.desc())
        ).all()
        return [_session_dict(sess, int(cnt)) for sess, cnt in rows]


def get_session(user_id: str, session_id: str) -> dict | None:
    with session_scope() as s:
        sess = s.scalar(select(ChatSession).where(ChatSession.id == session_id, ChatSession.user_id == user_id))
        return _session_dict(sess) if sess else None


def rename_session(user_id: str, session_id: str, title: str) -> dict | None:
    with session_scope() as s:
        sess = s.scalar(select(ChatSession).where(ChatSession.id == session_id, ChatSession.user_id == user_id))
        if sess is None:
            return None
        sess.title = (title.strip() or DEFAULT_SESSION_TITLE)[:120]
        return _session_dict(sess)


def set_message_feedback(user_id: str, message_id: int, value: int, reason: str | None = None) -> bool:
    """Record 1 (helpful), -1 (not helpful) or 0 (clear) plus optional failure tag on own message."""
    with session_scope() as s:
        msg = s.scalar(select(Message).where(Message.id == message_id, Message.user_id == user_id))
        if msg is None:
            return False
        msg.feedback = value or None
        msg.feedback_reason = reason.strip()[:64] if value == -1 and reason and reason.strip() else None
        return True


def delete_session(user_id: str, session_id: str) -> bool:
    with session_scope() as s:
        res = s.execute(delete(ChatSession).where(ChatSession.id == session_id, ChatSession.user_id == user_id))
        return affected_rows(res) > 0


def _message_dict(m: Message) -> dict:
    return {
        "id": m.id,
        "session_id": m.session_id,
        "question": m.question,
        "answer": m.answer,
        "standalone_query": m.standalone_query,
        "sources": m.sources or [],
        "stats": m.stats or {},
        "agent_trace": m.agent_trace or [],
        "plan_steps": m.plan_steps or [],
        "sql_result": m.sql_result,
        "web_results": m.web_results or [],
        "retrieval_time": m.retrieval_time,
        "generation_time": m.generation_time,
        "feedback": m.feedback,
        "feedback_reason": m.feedback_reason,
        "total_response_time": m.retrieval_time + m.generation_time,
        "created_at": _iso(m.created_at),
    }


def get_session_messages(user_id: str, session_id: str) -> list[dict]:
    with session_scope() as s:
        msgs = s.scalars(
            select(Message).where(Message.session_id == session_id, Message.user_id == user_id).order_by(Message.id)
        ).all()
        return [_message_dict(m) for m in msgs]


def save_chat_turn(
    user_id: str,
    session_id: str,
    question: str,
    answer: str,
    standalone_query: str | None = None,
    sources: list[dict] | None = None,
    stats: dict | None = None,
    agent_trace: list[dict] | None = None,
    plan_steps: list[str] | None = None,
    sql_result: dict | None = None,
    web_results: list[dict] | None = None,
    retrieval_time: float = 0.0,
    generation_time: float = 0.0,
) -> int | None:
    """Persist a Q&A turn. Returns None if session_id belongs to another tenant."""
    now = datetime.now(UTC)
    trace = agent_trace or []
    with session_scope() as s:
        sess = s.get(ChatSession, session_id)
        if sess is None:
            sess = ChatSession(id=session_id, user_id=user_id, title=question.strip()[:48] or DEFAULT_SESSION_TITLE)
            s.add(sess)
        elif sess.user_id != user_id:
            return None
        elif sess.title == DEFAULT_SESSION_TITLE and question.strip():
            sess.title = question.strip()[:48]
        sess.updated_at = now
        s.flush()

        msg = Message(
            session_id=session_id,
            user_id=user_id,
            question=question,
            answer=answer,
            standalone_query=standalone_query,
            sources=sources or [],
            stats=stats or {},
            agent_trace=trace,
            plan_steps=plan_steps or [],
            sql_result=sql_result,
            web_results=web_results or None,
            retrieval_time=float(retrieval_time),
            generation_time=float(generation_time),
        )
        s.add(msg)
        s.flush()
        s.add_all(
            AgentRun(
                message_id=msg.id,
                user_id=user_id,
                agent_name=str(step.get("agent", "unknown"))[:64],
                step_order=idx,
                status=str(step.get("status", "completed"))[:16],
                latency_ms=float(step.get("latency_ms", 0.0)),
                summary=str(step.get("summary", "")),
            )
            for idx, step in enumerate(trace, start=1)
        )
        return int(msg.id)


# --- Datasets registry -------------------------------------------------------------------
def list_datasets(user_id: str) -> list[dict]:
    with session_scope() as s:
        rows = s.scalars(select(Dataset).where(Dataset.user_id == user_id).order_by(Dataset.uploaded_at.desc())).all()
        return [
            {
                "source_name": d.source_name,
                "table_name": d.table_name,
                "row_count": d.row_count,
                "columns": d.columns or [],
                "uploaded_at": _iso(d.uploaded_at),
            }
            for d in rows
        ]


def clear_all_records(user_id: str) -> None:
    """Delete a tenant's datasets, workspace SQLite, and chat history (documents handled by vector_store)."""
    with session_scope() as s:
        s.execute(delete(Dataset).where(Dataset.user_id == user_id))
        s.execute(delete(WorkspaceDatabase).where(WorkspaceDatabase.user_id == user_id))
        s.execute(delete(ChatSession).where(ChatSession.user_id == user_id))


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(len(sorted_vals) * pct) - 1))
    return sorted_vals[idx]


# --- Analytics ---------------------------------------------------------------------------
def get_analytics_summary(user_id: str) -> dict:
    with session_scope() as s:
        agg = s.execute(
            select(
                func.count(Message.id),
                func.coalesce(func.avg(Message.retrieval_time), 0.0),
                func.coalesce(func.avg(Message.generation_time), 0.0),
                func.coalesce(func.avg(Message.retrieval_time + Message.generation_time), 0.0),
            ).where(Message.user_id == user_id)
        ).one()
        sessions_count = s.scalar(select(func.count()).select_from(ChatSession).where(ChatSession.user_id == user_id))
        datasets_count = s.scalar(select(func.count()).select_from(Dataset).where(Dataset.user_id == user_id))
        agent_rows = s.execute(
            select(AgentRun.agent_name, func.count(AgentRun.id), func.coalesce(func.avg(AgentRun.latency_ms), 0.0))
            .where(AgentRun.user_id == user_id)
            .group_by(AgentRun.agent_name)
            .order_by(func.count(AgentRun.id).desc())
        ).all()
        feedback_rows = s.execute(
            select(Message.feedback, func.count(Message.id))
            .where(Message.user_id == user_id, Message.feedback.is_not(None))
            .group_by(Message.feedback)
        ).all()
        reason_rows = s.execute(
            select(Message.feedback_reason, func.count(Message.id))
            .where(Message.user_id == user_id, Message.feedback == -1, Message.feedback_reason.is_not(None))
            .group_by(Message.feedback_reason)
            .order_by(func.count(Message.id).desc())
        ).all()
        msg_stats_rows = s.execute(
            select(Message.retrieval_time + Message.generation_time, Message.stats).where(Message.user_id == user_id)
        ).all()
        recent = s.execute(
            select(
                Message.id,
                Message.session_id,
                Message.question,
                Message.retrieval_time,
                Message.generation_time,
                Message.created_at,
            )
            .where(Message.user_id == user_id)
            .order_by(Message.id.desc())
            .limit(8)
        ).all()

    latencies_ms = sorted(float(t or 0.0) * 1000.0 for t, _ in msg_stats_rows)
    total_in_tokens = 0
    total_out_tokens = 0
    total_cost_usd = 0.0
    stage_totals: dict[str, list[float]] = {}
    for _, st in msg_stats_rows:
        if not isinstance(st, dict):
            continue
        total_in_tokens += int(st.get("input_tokens") or 0)
        total_out_tokens += int(st.get("output_tokens") or 0)
        total_cost_usd += float(st.get("estimated_cost_usd") or 0.0)
        timings = st.get("stage_timings_ms")
        if isinstance(timings, dict):
            for k, v in timings.items():
                stage_totals.setdefault(str(k), []).append(float(v or 0.0))

    return {
        "total_queries": int(agg[0]),
        "total_sessions": int(sessions_count or 0),
        "total_datasets": int(datasets_count or 0),
        "feedback": {
            "helpful": int(sum(n for v, n in feedback_rows if v == 1)),
            "not_helpful": int(sum(n for v, n in feedback_rows if v == -1)),
        },
        "feedback_reasons": [{"reason": r, "count": int(c)} for r, c in reason_rows],
        "avg_retrieval_time": round(float(agg[1]), 3),
        "avg_generation_time": round(float(agg[2]), 3),
        "avg_total_latency": round(float(agg[3]), 3),
        "p50_latency_ms": round(_percentile(latencies_ms, 0.50), 1),
        "p95_latency_ms": round(_percentile(latencies_ms, 0.95), 1),
        "total_input_tokens": total_in_tokens,
        "total_output_tokens": total_out_tokens,
        "total_cost_usd": round(total_cost_usd, 6),
        "stage_breakdown": [
            {"stage": st, "avg_ms": round(sum(vals) / len(vals), 1)} for st, vals in sorted(stage_totals.items())
        ],
        "agent_breakdown": [
            {"agent": name, "runs": int(runs), "avg_latency_ms": round(float(avg), 1)} for name, runs, avg in agent_rows
        ],
        "recent_queries": [
            {
                "id": r.id,
                "session_id": r.session_id,
                "question": r.question,
                "retrieval_time": r.retrieval_time,
                "generation_time": r.generation_time,
                "created_at": _iso(r.created_at),
            }
            for r in recent
        ],
    }


def export_system_rows(user_id: str, limit: int = 500) -> dict[str, tuple[list[str], list[tuple]]]:
    """Return the tenant's own app tables (as column names + rows) for the SQL sandbox."""
    from src.models import Document

    with session_scope() as s:
        docs = s.execute(
            select(
                Document.source_name, Document.file_type, Document.chunk_count, Document.size_bytes, Document.uploaded_at
            ).where(Document.user_id == user_id)
        ).all()
        sessions = s.execute(
            select(ChatSession.id, ChatSession.title, ChatSession.created_at, ChatSession.updated_at).where(
                ChatSession.user_id == user_id
            )
        ).all()
        messages = s.execute(
            select(
                Message.id,
                Message.session_id,
                Message.question,
                Message.answer,
                Message.retrieval_time,
                Message.generation_time,
                Message.created_at,
            )
            .where(Message.user_id == user_id)
            .order_by(Message.id.desc())
            .limit(limit)
        ).all()
        runs = s.execute(
            select(
                AgentRun.id,
                AgentRun.message_id,
                AgentRun.agent_name,
                AgentRun.step_order,
                AgentRun.status,
                AgentRun.latency_ms,
                AgentRun.summary,
                AgentRun.created_at,
            )
            .where(AgentRun.user_id == user_id)
            .order_by(AgentRun.id.desc())
            .limit(limit * 6)
        ).all()

    def _rows(rows) -> list[tuple]:
        return [tuple(_iso(v) if isinstance(v, datetime) else v for v in r) for r in rows]

    return {
        "documents": (["source_name", "file_type", "chunk_count", "size_bytes", "uploaded_at"], _rows(docs)),
        "sessions": (["id", "title", "created_at", "updated_at"], _rows(sessions)),
        "messages": (
            ["id", "session_id", "question", "answer", "retrieval_time", "generation_time", "created_at"],
            _rows(messages),
        ),
        "agent_runs": (
            ["id", "message_id", "agent_name", "step_order", "status", "latency_ms", "summary", "created_at"],
            _rows(runs),
        ),
    }
