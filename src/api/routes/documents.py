from concurrent.futures import ThreadPoolExecutor
import io
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, HTTPException, UploadFile
import pandas as pd
from starlette.concurrency import run_in_threadpool

from src.api.deps import CurrentUser
from src.config import get_settings
from src.document_loader import extract_text
from src.ingest import ingest_document_with_status
from src.observability import DOCUMENTS_INGESTED
from src.sql_agent import delete_dataset, get_sql_schema_summary, ingest_structured_file, workspace_size_bytes
from src.sql_store import clear_all_records, list_datasets
from src.vector_store import (
    create_ingestion_job,
    delete_document,
    get_document_chunks,
    get_ingestion_job,
    get_stored_chunks_count,
    get_uploaded_documents,
    list_document_records,
    list_ingestion_jobs,
    reset_collection,
    update_ingestion_job,
)

router = APIRouter(prefix="/api", tags=["documents"])
_UPLOAD_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ingest-worker")

ALLOWED_DOC_EXTENSIONS = {".pdf", ".docx", ".txt"}
ALLOWED_DATASET_EXTENSIONS = {".csv", ".sqlite", ".db"}
ALLOWED_EXTENSIONS = ALLOWED_DOC_EXTENSIONS | ALLOWED_DATASET_EXTENSIONS
_MAGIC = {".pdf": b"%PDF", ".docx": b"PK\x03\x04", ".sqlite": b"SQLite format 3\x00", ".db": b"SQLite format 3\x00"}


class NamedBytesIO(io.BytesIO):
    """BytesIO exposing .name and .size for loaders and dataset ingest."""

    def __init__(self, content: bytes, name: str):
        super().__init__(content)
        self.name = name
        self.size = len(content)


def safe_filename(raw_name: str | None) -> str:
    name = Path(raw_name or "document.txt").name.strip()
    return name[:255] or "document.txt"


def validate_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported file type '{ext or 'unknown'}'. Allowed: PDF, DOCX, TXT, CSV, SQLITE, DB.")
    return ext


def validate_content(ext: str, content: bytes) -> None:
    """Reject files whose bytes don't match the claimed type (cheap magic-number check)."""
    if not content:
        raise ValueError("File is empty.")
    magic = _MAGIC.get(ext)
    if magic and not content.startswith(magic):
        raise ValueError(f"File content does not look like a valid {ext} file.")


async def read_limited(upload: UploadFile, limit: int) -> bytes:
    """Read an upload in chunks, aborting as soon as it exceeds the size limit."""
    buf = bytearray()
    while chunk := await upload.read(64 * 1024):
        buf.extend(chunk)
        if len(buf) > limit:
            raise ValueError(f"File exceeds the {limit // (1024 * 1024)} MB upload limit.")
    return bytes(buf)


def _check_batch(files: list[UploadFile]) -> None:
    if len(files) > get_settings().max_files_per_upload:
        raise HTTPException(status_code=413, detail=f"At most {get_settings().max_files_per_upload} files per upload.")


def documents_payload(user_id: str) -> dict:
    docs = list_document_records(user_id)
    datasets = list_datasets(user_id)
    return {
        "documents": [{"name": d["name"], "chunks": d["chunks"], "size_bytes": d["size_bytes"]} for d in docs],
        "datasets": datasets,
        "chunks_count": get_stored_chunks_count(user_id),
        "documents_count": len(docs),
        "datasets_count": len(datasets),
    }


def _preview_single_file(content: bytes, name: str) -> dict:
    ext = validate_extension(name)
    validate_content(ext, content)
    if ext == ".csv":
        df = pd.read_csv(io.BytesIO(content), nrows=10)
        return {
            "name": name,
            "size": len(content),
            "kind": "dataset",
            "preview": df.to_string(index=False),
            "char_count": len(content),
            "error": None if len(df.columns) > 0 else "CSV has no columns.",
        }
    if ext in {".sqlite", ".db"}:
        return {
            "name": name,
            "size": len(content),
            "kind": "dataset",
            "preview": f"SQLite database binary ({len(content):,} bytes). Click 'Index Documents & Datasets' to register its tables.",
            "char_count": len(content),
            "error": None,
        }
    raw_text = extract_text(NamedBytesIO(content, name))
    text = raw_text.strip()
    return {
        "name": name,
        "size": len(content),
        "kind": "document",
        "preview": raw_text[:2500] if text else "",
        "char_count": len(raw_text),
        "error": None if text else "No extractable text found in this document.",
    }


@router.get("/documents")
async def list_documents(principal: CurrentUser) -> dict:
    return await run_in_threadpool(documents_payload, principal.user_id)


@router.post("/documents/preview")
async def preview_documents(principal: CurrentUser, files: list[UploadFile] = File(...)) -> dict:
    _check_batch(files)
    previews = []
    for f in files:
        name = safe_filename(f.filename)
        try:
            content = await read_limited(f, get_settings().max_upload_bytes)
            previews.append(await run_in_threadpool(_preview_single_file, content, name))
        except Exception as exc:
            previews.append({"name": name, "size": 0, "kind": "unknown", "preview": "", "char_count": 0, "error": str(exc)})
    return {"previews": previews}


def _ingest_one(user_id: str, is_guest: bool, name: str, content: bytes, job_id: str | None = None) -> dict:
    settings = get_settings()
    ext = validate_extension(name)
    validate_content(ext, content)
    wrapped = NamedBytesIO(content, name)

    def set_stage(stage: str) -> None:
        if job_id:
            update_ingestion_job(user_id, job_id, status=stage)

    if ext in ALLOWED_DATASET_EXTENSIONS:
        set_stage("parsing")
        limit_mb = settings.guest_max_dataset_mb if is_guest else settings.user_max_dataset_mb
        set_stage("indexing")
        ds_res = ingest_structured_file(user_id, wrapped, max_workspace_bytes=int(limit_mb * 1024 * 1024))
        return {
            "name": name,
            "kind": "dataset",
            "status": "indexed",
            "chunks": 0,
            "rows": int(ds_res.get("total_rows", 0)),
            "tables": [t["table_name"] for t in ds_res.get("tables", [])],
            "duplicate_of": None,
            "error": None,
        }

    max_docs = settings.guest_max_documents if is_guest else settings.user_max_documents
    existing = get_uploaded_documents(user_id)
    if name not in existing and len(existing) >= max_docs:
        raise ValueError(f"Document limit reached ({max_docs}). Delete a document to upload more.")
    res = ingest_document_with_status(user_id, wrapped, True, on_stage=set_stage)
    status: Literal["indexed", "replaced", "duplicate"]
    if res.get("duplicate_of"):
        status = "duplicate"
    elif res.get("replaced"):
        status = "replaced"
    else:
        status = "indexed"
    return {
        "name": name,
        "kind": "document",
        "status": status,
        "chunks": int(res.get("chunks", 0)),
        "rows": 0,
        "tables": [],
        "duplicate_of": res.get("duplicate_of"),
        "error": None,
    }


def _run_async_job(user_id: str, is_guest: bool, name: str, content: bytes, job_id: str) -> None:
    try:
        item = _ingest_one(user_id, is_guest, name, content, job_id=job_id)
        final_status = "duplicate" if item["status"] == "duplicate" else "ready"
        update_ingestion_job(
            user_id,
            job_id,
            status=final_status,
            chunks=item["chunks"],
            rows=item["rows"],
            tables=item["tables"],
            duplicate_of=item["duplicate_of"],
            error=None,
        )
        DOCUMENTS_INGESTED.labels(kind=item["kind"], status=item["status"]).inc()
    except Exception as exc:
        DOCUMENTS_INGESTED.labels(kind="unknown", status="error").inc()
        update_ingestion_job(user_id, job_id, status="failed", error=str(exc))


@router.post("/documents/upload/async", status_code=202)
async def upload_documents_async(principal: CurrentUser, files: list[UploadFile] = File(...)) -> dict:
    """Queue document/dataset uploads for background ingestion and return job descriptors for polling."""
    _check_batch(files)
    jobs: list[dict] = []
    for f in files:
        name = safe_filename(f.filename)
        ext = Path(name).suffix.lstrip(".").lower() or "txt"
        try:
            content = await read_limited(f, get_settings().max_upload_bytes)
            ext_dot = validate_extension(name)
            validate_content(ext_dot, content)
            job = await run_in_threadpool(create_ingestion_job, principal.user_id, name, ext, len(content), "queued")
            _UPLOAD_EXECUTOR.submit(_run_async_job, principal.user_id, principal.is_guest, name, content, job["id"])
            jobs.append(job)
        except Exception as exc:
            job = await run_in_threadpool(create_ingestion_job, principal.user_id, name, ext, 0, "failed")
            updated = await run_in_threadpool(update_ingestion_job, principal.user_id, job["id"], status="failed", error=str(exc))
            jobs.append(updated or job)
    return {"jobs": jobs}


@router.get("/documents/jobs")
async def get_upload_jobs(principal: CurrentUser) -> dict:
    return {"jobs": await run_in_threadpool(list_ingestion_jobs, principal.user_id)}


@router.get("/documents/jobs/{job_id}")
async def get_upload_job(job_id: str, principal: CurrentUser) -> dict:
    job = await run_in_threadpool(get_ingestion_job, principal.user_id, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Ingestion job not found.")
    return {"job": job}


@router.get("/documents/{source_name}/chunks")
async def list_document_chunks(source_name: str, principal: CurrentUser) -> dict:
    safe_name = safe_filename(source_name)
    docs = await run_in_threadpool(get_uploaded_documents, principal.user_id)
    if safe_name not in docs:
        raise HTTPException(status_code=404, detail=f"Document '{safe_name}' not found.")
    chunks = await run_in_threadpool(get_document_chunks, principal.user_id, safe_name)
    return {"source": safe_name, "chunks": chunks}


@router.post("/documents/upload")
async def upload_documents(principal: CurrentUser, files: list[UploadFile] = File(...)) -> dict:
    _check_batch(files)
    results = []
    for f in files:
        name = safe_filename(f.filename)
        try:
            content = await read_limited(f, get_settings().max_upload_bytes)
            item = await run_in_threadpool(_ingest_one, principal.user_id, principal.is_guest, name, content)
            DOCUMENTS_INGESTED.labels(kind=item["kind"], status=item["status"]).inc()
        except Exception as exc:
            DOCUMENTS_INGESTED.labels(kind="unknown", status="error").inc()
            item = {
                "name": name,
                "kind": "unknown",
                "status": "error",
                "chunks": 0,
                "rows": 0,
                "tables": [],
                "duplicate_of": None,
                "error": str(exc),
            }
        results.append(item)

    payload = await run_in_threadpool(documents_payload, principal.user_id)
    payload["total_indexed"] = sum(r["chunks"] for r in results)
    payload["total_rows"] = sum(r["rows"] for r in results)
    payload["results"] = results
    return payload


@router.delete("/documents/{source_name}")
def remove_document(source_name: str, principal: CurrentUser) -> dict:
    if not delete_document(principal.user_id, safe_filename(source_name)):
        raise HTTPException(status_code=404, detail=f"Document '{safe_filename(source_name)}' not found.")
    return documents_payload(principal.user_id)


@router.delete("/documents")
def clear_documents(principal: CurrentUser) -> dict:
    reset_collection(principal.user_id)
    clear_all_records(principal.user_id)
    return documents_payload(principal.user_id)


@router.get("/datasets")
def get_datasets(principal: CurrentUser) -> dict:
    return {
        "datasets": list_datasets(principal.user_id),
        "schema": get_sql_schema_summary(principal.user_id),
        "storage_bytes": workspace_size_bytes(principal.user_id),
    }


@router.delete("/datasets/{table_name}")
def remove_dataset(table_name: str, principal: CurrentUser) -> dict:
    if not delete_dataset(principal.user_id, table_name):
        raise HTTPException(status_code=404, detail=f"Dataset table '{table_name}' not found.")
    return {"datasets": list_datasets(principal.user_id), "schema": get_sql_schema_summary(principal.user_id)}
