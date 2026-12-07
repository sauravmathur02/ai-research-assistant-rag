from contextlib import asynccontextmanager
import hashlib
import io
import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from google.api_core.exceptions import ResourceExhausted
import pandas as pd
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

from src.agents import run_multi_agent_query
from src.document_loader import extract_text
from src.ingest import ingest_document_with_status
from src.llm import MODEL_NAME, is_api_configured
from src.rag import ask_question
from src.search import search_knowledge_base, web_search
from src.sql_agent import (
    execute_read_only_sql,
    get_sql_schema_summary,
    ingest_structured_file,
    run_text_to_sql,
)
from src.sql_store import (
    clear_all_records,
    create_session,
    delete_dataset,
    delete_session,
    get_analytics_summary,
    get_session,
    get_session_messages,
    init_db,
    list_datasets,
    list_sessions,
    reconcile_chroma_documents,
    remove_document_record,
    save_chat_turn,
    upsert_document,
)
from src.vector_store import (
    delete_document,
    get_document_chunk_counts,
    get_stored_chunks_count,
    get_uploaded_documents,
    reset_collection,
)

ALLOWED_DOC_EXTENSIONS = {".pdf", ".docx", ".txt"}
ALLOWED_DATASET_EXTENSIONS = {".csv", ".sqlite", ".db"}
ALLOWED_EXTENSIONS = ALLOWED_DOC_EXTENSIONS | ALLOWED_DATASET_EXTENSIONS
FRONTEND_DIST = Path(__file__).resolve().parent / "frontend" / "dist"


class _NamedBytesIO(io.BytesIO):
    """BytesIO wrapper exposing .name and .size for loaders and dataset ingest."""

    def __init__(self, content: bytes, name: str):
        super().__init__(content)
        self.name = name
        self.size = len(content)


class ChatTurn(BaseModel):
    question: str
    answer: str


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1)
    chat_history: list[ChatTurn] = Field(default_factory=list)
    force_comparison: bool = False
    use_multi_agent: bool = True
    enable_web_search: bool = False
    session_id: str | None = None

    @field_validator("question")
    @classmethod
    def question_must_not_be_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Question cannot be empty.")
        return stripped


class SessionCreateRequest(BaseModel):
    title: str = "New Research Session"


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    mode: Literal["hybrid", "semantic", "keyword"] = "hybrid"
    source_filter: list[str] = Field(default_factory=list)
    top_k: int = Field(default=10, ge=1, le=50)
    min_similarity: int = Field(default=0, ge=0, le=100)
    include_web: bool = False

    @field_validator("query")
    @classmethod
    def query_must_not_be_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Search query cannot be empty.")
        return stripped


class SqlRequest(BaseModel):
    question: str | None = None
    sql: str | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    reconcile_chroma_documents(get_document_chunk_counts())
    yield


app = FastAPI(title="AI Research Assistant API", version="3.0.0", lifespan=lifespan)

cors_origins = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000",
    ).split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _safe_filename(raw_name: str | None) -> str:
    return Path(raw_name or "document.txt").name


def _validate_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext or 'unknown'}'. Allowed: PDF, DOCX, TXT, CSV, SQLITE, DB."
        )
    return ext


def _build_documents_payload() -> dict:
    docs = get_uploaded_documents()
    counts = get_document_chunk_counts()
    reconcile_chroma_documents(counts)
    datasets = list_datasets()
    total_chunks = get_stored_chunks_count()
    return {
        "documents": [{"name": doc, "chunks": counts.get(doc, 0)} for doc in docs],
        "datasets": datasets,
        "chunks_count": total_chunks,
        "documents_count": len(docs),
        "datasets_count": len(datasets),
    }


def _preview_single_file(content: bytes, name: str) -> dict:
    ext = _validate_extension(name)
    if ext == ".csv":
        df = pd.read_csv(io.BytesIO(content), nrows=10)
        preview = df.to_string(index=False)
        return {
            "name": name,
            "size": len(content),
            "kind": "dataset",
            "preview": preview,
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
            "error": None if content else "SQLite file is empty.",
        }

    wrapped = _NamedBytesIO(content, name)
    raw_text = extract_text(wrapped)
    text = raw_text.strip()
    return {
        "name": name,
        "size": len(content),
        "kind": "document",
        "preview": raw_text[:2500] if text else "",
        "char_count": len(raw_text),
        "error": None if text else "No extractable text found in this document.",
    }


@app.get("/api/health")
def health():
    init_db()
    docs = get_uploaded_documents()
    chunks_count = get_stored_chunks_count()
    datasets = list_datasets()
    sessions = list_sessions()
    return {
        "status": "ok",
        "db_status": "connected" if (chunks_count > 0 or datasets) else "ready",
        "documents_count": len(docs),
        "chunks_count": chunks_count,
        "datasets_count": len(datasets),
        "sessions_count": len(sessions),
        "llm_model": MODEL_NAME,
        "llm_configured": is_api_configured(),
        "embedding_model": "MiniLM-L6-v2",
        "retrieval_strategy": "LangGraph Multi-Agent + Hybrid Search + SQL",
    }


@app.get("/api/documents")
def list_documents():
    return _build_documents_payload()


@app.post("/api/documents/preview")
async def preview_documents(files: list[UploadFile] = File(...)):
    previews = []
    for f in files:
        name = _safe_filename(f.filename)
        content = await f.read()
        try:
            item = await run_in_threadpool(_preview_single_file, content, name)
            previews.append(item)
        except Exception as exc:
            previews.append(
                {
                    "name": name,
                    "size": len(content),
                    "kind": "unknown",
                    "preview": "",
                    "char_count": 0,
                    "error": str(exc),
                }
            )
    return {"previews": previews}


@app.post("/api/documents/upload")
async def upload_documents(files: list[UploadFile] = File(...)):
    results = []
    total_indexed = 0
    total_rows = 0

    for f in files:
        name = _safe_filename(f.filename)
        content = await f.read()
        try:
            ext = _validate_extension(name)
            wrapped = _NamedBytesIO(content, name)

            if ext in ALLOWED_DATASET_EXTENSIONS:
                ds_res = await run_in_threadpool(ingest_structured_file, wrapped)
                rows = int(ds_res.get("total_rows", 0))
                total_rows += rows
                table_names = [t["table_name"] for t in ds_res.get("tables", [])]
                results.append(
                    {
                        "name": name,
                        "kind": "dataset",
                        "status": "indexed",
                        "chunks": 0,
                        "rows": rows,
                        "tables": table_names,
                        "duplicate_of": None,
                        "error": None,
                    }
                )
            else:
                res = await run_in_threadpool(ingest_document_with_status, wrapped, True)
                if res.get("duplicate_of"):
                    status: Literal["indexed", "replaced", "duplicate", "error"] = "duplicate"
                elif res.get("replaced"):
                    status = "replaced"
                else:
                    status = "indexed"

                chunks = int(res.get("chunks", 0))
                total_indexed += chunks

                if status in {"indexed", "replaced"}:
                    content_hash = hashlib.sha256(content).hexdigest()
                    upsert_document(
                        source_name=name,
                        file_type=ext.lstrip("."),
                        content_hash=content_hash,
                        chunk_count=chunks,
                        size_bytes=len(content),
                    )

                results.append(
                    {
                        "name": name,
                        "kind": "document",
                        "status": status,
                        "chunks": chunks,
                        "rows": 0,
                        "tables": [],
                        "duplicate_of": res.get("duplicate_of"),
                        "error": None,
                    }
                )
        except Exception as exc:
            results.append(
                {
                    "name": name,
                    "kind": "unknown",
                    "status": "error",
                    "chunks": 0,
                    "rows": 0,
                    "tables": [],
                    "duplicate_of": None,
                    "error": str(exc),
                }
            )

    payload = _build_documents_payload()
    payload["total_indexed"] = total_indexed
    payload["total_rows"] = total_rows
    payload["results"] = results
    return payload


@app.delete("/api/documents/{source_name}")
def remove_document(source_name: str):
    safe_name = _safe_filename(source_name)
    if safe_name not in get_uploaded_documents():
        raise HTTPException(status_code=404, detail=f"Document '{safe_name}' not found.")
    delete_document(safe_name)
    remove_document_record(safe_name)
    return _build_documents_payload()


@app.delete("/api/documents")
def clear_documents():
    reset_collection()
    clear_all_records()
    return _build_documents_payload()


@app.get("/api/datasets")
def get_datasets():
    return {"datasets": list_datasets(), "schema": get_sql_schema_summary()}


@app.delete("/api/datasets/{table_name}")
def remove_dataset(table_name: str):
    deleted = delete_dataset(table_name)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Dataset table '{table_name}' not found.")
    return {"datasets": list_datasets(), "schema": get_sql_schema_summary()}


@app.get("/api/sessions")
def get_sessions():
    return {"sessions": list_sessions()}


@app.post("/api/sessions")
def new_session(request: SessionCreateRequest):
    session = create_session(title=request.title.strip() or "New Research Session")
    return {"session": session}


@app.get("/api/sessions/{session_id}")
def read_session(session_id: str):
    sess = get_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    return {"session": sess, "messages": get_session_messages(session_id)}


@app.delete("/api/sessions/{session_id}")
def remove_session(session_id: str):
    if not delete_session(session_id):
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    return {"sessions": list_sessions()}


@app.post("/api/search")
def search_docs(request: SearchRequest):
    kb_res = search_knowledge_base(
        query=request.query,
        mode=request.mode,
        source_filter=request.source_filter,
        top_k=request.top_k,
        min_similarity=request.min_similarity,
    )
    web_res = web_search(request.query, max_results=5) if request.include_web else None
    return {
        **kb_res,
        "web_results": web_res.get("results", []) if web_res else [],
        "web_error": web_res.get("error") if web_res else None,
        "web_latency": web_res.get("latency", 0.0) if web_res else 0.0,
    }


@app.get("/api/sql/schema")
def sql_schema():
    return {"schema": get_sql_schema_summary(), "datasets": list_datasets()}


@app.post("/api/sql")
def run_sql_endpoint(request: SqlRequest):
    if request.sql and request.sql.strip():
        result = execute_read_only_sql(request.sql)
        result["mode"] = "direct"
        return result
    if request.question and request.question.strip():
        return run_text_to_sql(request.question.strip())
    raise HTTPException(status_code=422, detail="Provide either a natural-language 'question' or a read-only 'sql' query.")


@app.get("/api/analytics/history")
def analytics_history():
    return get_analytics_summary()


@app.post("/api/query")
def query_rag(request: QueryRequest):
    history_dicts = [{"question": h.question, "answer": h.answer} for h in request.chat_history]
    try:
        if request.use_multi_agent:
            out = run_multi_agent_query(
                request.question,
                chat_history=history_dicts,
                force_comparison=request.force_comparison,
                enable_web_search=request.enable_web_search,
            )
        else:
            answer, sources, ret_t, gen_t, standalone, stats = ask_question(
                request.question,
                chat_history=history_dicts,
                force_comparison=request.force_comparison,
            )
            out = {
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
    except ResourceExhausted:
        raise HTTPException(
            status_code=429,
            detail="Gemini API quota exceeded. Please wait a moment and retry.",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Query failed: {exc}")

    session_id = request.session_id
    message_id = None
    if session_id:
        message_id = save_chat_turn(
            session_id=session_id,
            question=request.question,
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

    out["session_id"] = session_id
    out["message_id"] = message_id
    return out


assets_dir = FRONTEND_DIST / "assets"
if assets_dir.is_dir():
    app.mount("/assets", StaticFiles(directory=assets_dir), name="frontend-assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API route not found.")

    if FRONTEND_DIST.is_dir():
        dist_root = FRONTEND_DIST.resolve()
        if full_path:
            candidate = (dist_root / full_path).resolve()
            if candidate.is_relative_to(dist_root) and candidate.is_file():
                return FileResponse(candidate)
        index_file = dist_root / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)

    raise HTTPException(
        status_code=404,
        detail="Frontend build not found. Run 'npm run build' in frontend/ or start Vite dev server on port 5173.",
    )
