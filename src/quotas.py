"""Postgres-backed fixed-window rate limits and daily quotas.

Counters live in the database so limits hold across multiple app instances and restarts.
Each check is a single atomic ``INSERT ... ON CONFLICT DO UPDATE ... RETURNING``.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, text

from src.db import affected_rows, session_scope
from src.models import RateCounter
from src.observability import QUOTA_REJECTIONS


class QuotaExceeded(Exception):
    def __init__(self, kind: str, limit: int, retry_after: int, message: str):
        super().__init__(message)
        self.kind = kind
        self.limit = limit
        self.retry_after = retry_after
        self.message = message


@dataclass(frozen=True)
class Window:
    seconds: int

    def start(self, now: datetime) -> datetime:
        epoch = int(now.timestamp())
        return datetime.fromtimestamp(epoch - epoch % self.seconds, tz=UTC)


MINUTE = Window(60)
DAY = Window(86400)

_UPSERT = text(
    """
    INSERT INTO rate_counters (key, window_start, count, expires_at)
    VALUES (:key, :window_start, :amount, :expires_at)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_counters.count + :amount
    RETURNING count
    """
)


def hit(key: str, window: Window, limit: int, kind: str, amount: int = 1, message: str | None = None) -> int:
    """Increment the fixed-window counter for key; raise QuotaExceeded past limit."""
    now = datetime.now(UTC)
    window_start = window.start(now)
    expires_at = window_start + timedelta(seconds=window.seconds * 2)
    with session_scope() as s:
        count = int(
            s.execute(
                _UPSERT,
                {"key": key, "window_start": window_start, "amount": amount, "expires_at": expires_at},
            ).scalar_one()
        )
        if count > limit:
            # Roll back the increment so rejected requests don't consume quota.
            s.rollback()
            retry_after = int((window_start + timedelta(seconds=window.seconds) - now).total_seconds()) + 1
            QUOTA_REJECTIONS.labels(kind=kind).inc()
            raise QuotaExceeded(kind, limit, retry_after, message or f"Rate limit exceeded ({limit} per window).")
    return count


def hit_sliding(key: str, window: Window, limit: int, kind: str, amount: int = 1, message: str | None = None) -> int:
    """Sliding-window rate limit using linear interpolation across the previous and current buckets."""
    now = datetime.now(UTC)
    window_start = window.start(now)
    prev_start = window_start - timedelta(seconds=window.seconds)
    expires_at = window_start + timedelta(seconds=window.seconds * 2)
    elapsed = (now - window_start).total_seconds()
    prev_weight = max(0.0, 1.0 - (elapsed / window.seconds))

    with session_scope() as s:
        prev_count = int(
            s.scalar(select(RateCounter.count).where(RateCounter.key == key, RateCounter.window_start == prev_start)) or 0
        )
        curr_count = int(
            s.execute(
                _UPSERT,
                {"key": key, "window_start": window_start, "amount": amount, "expires_at": expires_at},
            ).scalar_one()
        )
        weighted = prev_count * prev_weight + curr_count
        if weighted > limit:
            s.rollback()
            retry_after = max(1, int(window.seconds - elapsed) + 1)
            QUOTA_REJECTIONS.labels(kind=kind).inc()
            raise QuotaExceeded(kind, limit, retry_after, message or f"Rate limit exceeded ({limit} per {window.seconds}s).")
    return round(weighted)


def current(key: str, window: Window) -> int:
    window_start = window.start(datetime.now(UTC))
    with session_scope() as s:
        value = s.scalar(select(RateCounter.count).where(RateCounter.key == key, RateCounter.window_start == window_start))
    return int(value or 0)


def purge_expired() -> int:
    with session_scope() as s:
        res = s.execute(delete(RateCounter).where(RateCounter.expires_at < datetime.now(UTC)))
        return affected_rows(res)
