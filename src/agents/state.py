from typing import Literal, TypedDict


class ResearchState(TypedDict, total=False):
    user_id: str
    stream_tokens: bool
    question: str
    chat_history: list[dict]
    uploaded_docs: list[str]
    dataset_tables: list[str]
    force_comparison: bool
    enable_web_search: bool

    standalone_query: str
    intent: Literal["rag", "compare", "sql", "hybrid_sql_rag", "web"]
    plan_steps: list[str]
    targeted_docs: list[str]
    need_rag: bool
    need_sql: bool
    need_web: bool

    sources: list[dict]
    sql_result: dict | None
    web_results: list[dict]

    draft_answer: str
    answer: str
    verification_notes: str
    retry_count: int
    escalate_web: bool
    fallback_used: bool
    retrieval_time: float
    generation_time: float
    agent_trace: list[dict]
    retrieval_stats: dict
