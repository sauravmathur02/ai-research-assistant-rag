"""Demo workspace seeding and periodic maintenance (expired guests, caches, counters)."""

from datetime import UTC, datetime, timedelta
import hashlib
import io
import logging
from pathlib import Path

from sqlalchemy import delete, select

from src.config import get_settings
from src.db import affected_rows, session_scope
from src.models import Dataset, LLMCacheEntry, RefreshToken, User, WorkspaceDatabase
from src.quotas import purge_expired

logger = logging.getLogger("ara.workspace")

TEMPLATE_USER_ID = "00000000000000000000000000demo00"
SAMPLE_DIR = Path(__file__).resolve().parent.parent / "sample_data"


class _NamedBytesIO(io.BytesIO):
    def __init__(self, content: bytes, name: str):
        super().__init__(content)
        self.name = name
        self.size = len(content)


def _sample_files() -> list[Path]:
    if not SAMPLE_DIR.is_dir():
        return []
    return sorted(p for p in SAMPLE_DIR.iterdir() if p.suffix.lower() in {".txt", ".pdf", ".docx", ".csv"})


def _sample_fingerprint(files: list[Path]) -> str:
    h = hashlib.sha256()
    for p in files:
        h.update(p.name.encode())
        h.update(p.read_bytes())
    return h.hexdigest()[:16]


def ensure_template_workspace() -> None:
    """Index sample_data/ once into a hidden template tenant; re-index when the files change."""
    from src.ingest import ingest_document_with_status
    from src.sql_agent import ingest_structured_file
    from src.sql_store import clear_all_records
    from src.vector_store import reset_collection

    files = _sample_files()
    if not files:
        return
    fingerprint = _sample_fingerprint(files)
    with session_scope() as s:
        tpl = s.get(User, TEMPLATE_USER_ID)
        if tpl is not None and tpl.display_name == f"template:{fingerprint}":
            return
        if tpl is None:
            s.add(User(id=TEMPLATE_USER_ID, display_name="template:pending", is_guest=False, is_template=True))

    reset_collection(TEMPLATE_USER_ID)
    clear_all_records(TEMPLATE_USER_ID)
    for path in files:
        wrapped = _NamedBytesIO(path.read_bytes(), path.name)
        if path.suffix.lower() == ".csv":
            ingest_structured_file(TEMPLATE_USER_ID, wrapped)
        else:
            ingest_document_with_status(TEMPLATE_USER_ID, wrapped, skip_duplicates=False)

    with session_scope() as s:
        tpl = s.get(User, TEMPLATE_USER_ID)
        assert tpl is not None
        tpl.display_name = f"template:{fingerprint}"
    logger.info("Demo template workspace indexed (%d files)", len(files))


def seed_workspace_from_template(user_id: str) -> None:
    """Give a new guest the sample documents and dataset (cheap SQL copy, no re-embedding)."""
    from src.vector_store import copy_documents

    try:
        copy_documents(TEMPLATE_USER_ID, user_id)
        with session_scope() as s:
            ws = s.get(WorkspaceDatabase, TEMPLATE_USER_ID)
            if ws is not None and ws.sqlite_blob:
                s.add(WorkspaceDatabase(user_id=user_id, sqlite_blob=ws.sqlite_blob, size_bytes=ws.size_bytes, version=1))
            for ds in s.scalars(select(Dataset).where(Dataset.user_id == TEMPLATE_USER_ID)).all():
                s.add(
                    Dataset(
                        user_id=user_id,
                        source_name=ds.source_name,
                        table_name=ds.table_name,
                        row_count=ds.row_count,
                        columns=ds.columns,
                    )
                )
    except Exception as exc:  # seeding is best-effort; an empty workspace still works
        logger.warning("Seeding guest workspace failed: %s", exc)


def run_maintenance() -> dict:
    """Delete expired guests (cascades to all their data) and purge stale caches/counters."""
    now = datetime.now(UTC)
    settings = get_settings()
    with session_scope() as s:
        guests = affected_rows(
            s.execute(delete(User).where(User.is_guest.is_(True), User.expires_at.is_not(None), User.expires_at < now))
        )
        tokens = affected_rows(s.execute(delete(RefreshToken).where(RefreshToken.expires_at < now)))
        cache_cutoff = now - timedelta(hours=settings.llm_cache_ttl_hours)
        cache = affected_rows(s.execute(delete(LLMCacheEntry).where(LLMCacheEntry.created_at < cache_cutoff)))
    counters = purge_expired()
    result = {"expired_guests": guests, "expired_tokens": tokens, "cache_entries": cache, "counters": counters}
    logger.info("Maintenance complete: %s", result)
    return result
