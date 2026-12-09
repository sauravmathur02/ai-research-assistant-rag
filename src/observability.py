"""Logging, request correlation, Prometheus metrics, Sentry, and Langfuse tracing."""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
import json
import logging
import sys
import time
from typing import Any

from prometheus_client import Counter, Histogram

from src.config import get_settings

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")
user_id_var: ContextVar[str] = ContextVar("user_id", default="-")

# --- Prometheus metrics ---------------------------------------------------
HTTP_REQUESTS = Counter("ara_http_requests_total", "HTTP requests", ["method", "route", "status"])
HTTP_LATENCY = Histogram(
    "ara_http_request_duration_seconds",
    "HTTP request latency",
    ["method", "route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 40),
)
LLM_CALLS = Counter("ara_llm_calls_total", "LLM calls", ["purpose", "outcome"])
LLM_LATENCY = Histogram(
    "ara_llm_call_duration_seconds", "LLM call latency", ["purpose"], buckets=(0.1, 0.25, 0.5, 1, 2, 4, 8, 16, 32)
)
AGENT_STEP_LATENCY = Histogram(
    "ara_agent_step_duration_seconds",
    "LangGraph node latency",
    ["agent"],
    buckets=(0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10),
)
RETRIEVAL_LATENCY = Histogram(
    "ara_retrieval_duration_seconds",
    "Vector/keyword retrieval latency",
    ["mode"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2),
)
QUOTA_REJECTIONS = Counter("ara_quota_rejections_total", "Requests rejected by quotas/rate limits", ["kind"])
DOCUMENTS_INGESTED = Counter("ara_documents_ingested_total", "Documents ingested", ["kind", "status"])


# --- Logging ----------------------------------------------------------------
class _ContextFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get()
        record.user_id = user_id_var.get()
        return True


class _JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
            "user_id": getattr(record, "user_id", "-"),
        }
        for key in ("method", "path", "status", "duration_ms"):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging() -> None:
    settings = get_settings()
    handler = logging.StreamHandler(sys.stdout)
    handler.addFilter(_ContextFilter())
    if settings.log_json:
        handler.setFormatter(_JsonFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s"))
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(settings.log_level.upper())
    for noisy in ("httpx", "httpcore", "urllib3", "sentence_transformers", "primp"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


# --- Sentry -------------------------------------------------------------------
def init_sentry() -> None:
    settings = get_settings()
    if not settings.sentry_dsn:
        return
    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        release=settings.app_version,
        traces_sample_rate=0.1,
    )


# --- Langfuse (LLM tracing) ---------------------------------------------------------
_langfuse_client: Any = None
_langfuse_checked = False


def _get_langfuse() -> Any:
    global _langfuse_client, _langfuse_checked
    if _langfuse_checked:
        return _langfuse_client
    _langfuse_checked = True
    settings = get_settings()
    if settings.langfuse_public_key and settings.langfuse_secret_key:
        try:
            from langfuse import Langfuse

            _langfuse_client = Langfuse(
                public_key=settings.langfuse_public_key,
                secret_key=settings.langfuse_secret_key,
                host=settings.langfuse_host,
                environment=settings.environment,
                release=settings.app_version,
            )
        except Exception as exc:  # tracing must never break the request path
            logging.getLogger("ara.observability").warning("Langfuse disabled: %s", exc)
    return _langfuse_client


class _NullObservation:
    def update(self, **_: Any) -> None:
        return None


@contextmanager
def trace_observation(name: str, as_type: str = "span", **attrs: Any) -> Iterator[Any]:
    """Open a Langfuse observation when configured; otherwise a no-op object with .update()."""
    client = _get_langfuse()
    if client is None:
        yield _NullObservation()
        return
    try:
        cm = client.start_as_current_observation(name=name, as_type=as_type, **attrs)
        obs = cm.__enter__()
    except Exception:
        yield _NullObservation()
        return
    try:
        yield obs
    except BaseException as exc:
        cm.__exit__(type(exc), exc, exc.__traceback__)
        raise
    else:
        cm.__exit__(None, None, None)


def flush_tracing() -> None:
    client = _get_langfuse()
    if client is not None:
        try:
            client.flush()
        except Exception:  # noqa: S110 - tracing flush must never fail a shutdown
            pass


@contextmanager
def timed(histogram: Histogram, **labels: str) -> Iterator[None]:
    start = time.perf_counter()
    try:
        yield
    finally:
        histogram.labels(**labels).observe(time.perf_counter() - start)
