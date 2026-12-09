"""FastAPI application factory: middleware, error handling, health, metrics, background jobs."""

import asyncio
from contextlib import asynccontextmanager
import logging
from pathlib import Path
import threading
import time
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from starlette.concurrency import run_in_threadpool

from src.api.routes import auth as auth_routes
from src.api.routes import documents, query, workspace
from src.auth import AuthError
from src.config import get_settings
from src.db import get_engine, ping
from src.llm import LLMQuotaError, get_model_name, is_api_configured
from src.observability import HTTP_LATENCY, HTTP_REQUESTS, configure_logging, flush_tracing, init_sentry, request_id_var
from src.quotas import QuotaExceeded

logger = logging.getLogger("ara.app")
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
MAINTENANCE_INTERVAL_SECONDS = 3600

_state = {"models_ready": False, "started_at": time.time()}


def _startup_work() -> None:
    """Load models in the background so the server accepts health checks immediately.

    Demo data is seeded once per deploy by ``python -m src.cli seed`` (see scripts/start.sh),
    not here, so multiple workers never race on it.
    """
    from src.embedding import warm_up

    try:
        warm_up()
        _state["models_ready"] = True
    except Exception:
        logger.exception("Startup warm-up failed")


async def _maintenance_loop() -> None:
    from src.workspace import run_maintenance

    while True:
        try:
            await run_in_threadpool(run_maintenance)
        except Exception:
            logger.exception("Maintenance run failed")
        await asyncio.sleep(MAINTENANCE_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_logging()
    settings.validate_for_production()
    init_sentry()
    if settings.environment != "test":
        threading.Thread(target=_startup_work, name="startup-warmup", daemon=True).start()
        task = asyncio.create_task(_maintenance_loop())
    else:
        task = None
    logger.info("API started (env=%s, llm=%s)", settings.environment, settings.llm_provider)
    yield
    if task:
        task.cancel()
    flush_tracing()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="AI Research Assistant API",
        version=settings.app_version,
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_origin_regex=settings.cors_origin_regex or None,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Gemini-Api-Key", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Retry-After"],
        max_age=600,
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
        token = request_id_var.set(rid[:64])
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
        finally:
            elapsed = time.perf_counter() - start
            route = request.scope.get("route")
            route_path = getattr(route, "path", "unmatched")
            if route_path.startswith("/api") or route_path == "/metrics":
                HTTP_REQUESTS.labels(request.method, route_path, str(status)).inc()
                HTTP_LATENCY.labels(request.method, route_path).observe(elapsed)
                logger.info(
                    "%s %s -> %s (%.1f ms)",
                    request.method,
                    request.url.path,
                    status,
                    elapsed * 1000,
                    extra={
                        "method": request.method,
                        "path": request.url.path,
                        "status": status,
                        "duration_ms": round(elapsed * 1000, 1),
                    },
                )
            request_id_var.reset(token)
        response.headers["X-Request-ID"] = rid
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    @app.exception_handler(AuthError)
    async def _auth_error(_req: Request, exc: AuthError):
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        return JSONResponse({"detail": exc.message}, status_code=exc.status_code, headers=headers)

    @app.exception_handler(QuotaExceeded)
    async def _quota_error(_req: Request, exc: QuotaExceeded):
        return JSONResponse(
            {"detail": exc.message, "kind": exc.kind, "limit": exc.limit},
            status_code=429,
            headers={"Retry-After": str(exc.retry_after)},
        )

    @app.exception_handler(LLMQuotaError)
    async def _llm_quota(_req: Request, exc: LLMQuotaError):
        return JSONResponse({"detail": str(exc), "kind": "llm_quota"}, status_code=429)

    @app.exception_handler(RequestValidationError)
    async def _validation(_req: Request, exc: RequestValidationError):
        errors = [{"loc": e.get("loc"), "msg": e.get("msg")} for e in exc.errors()]
        return JSONResponse({"detail": errors[0]["msg"] if errors else "Invalid request.", "errors": errors}, status_code=422)

    @app.exception_handler(Exception)
    async def _unhandled(_req: Request, exc: Exception):
        logger.exception("Unhandled error: %s", exc)
        return JSONResponse({"detail": "Internal server error.", "request_id": request_id_var.get()}, status_code=500)

    @app.get("/api/health", tags=["system"])
    @app.get("/health/live", tags=["system"])
    def health() -> dict:
        """Liveness: the process is up. Cheap and dependency-free."""
        return {
            "status": "ok",
            "version": settings.app_version,
            "llm_provider": settings.llm_provider,
            "llm_model": get_model_name(),
            "llm_configured": is_api_configured(),
            "embedding_model": "all-MiniLM-L6-v2",
            "reranker_enabled": settings.reranker_enabled,
            "retrieval_strategy": "LangGraph Multi-Agent + pgvector Hybrid RRF + SQL Sandbox",
            "uptime_seconds": int(time.time() - _state["started_at"]),
        }

    @app.get("/api/ready", tags=["system"])
    @app.get("/health/ready", tags=["system"])
    def ready() -> JSONResponse:
        """Readiness: Postgres reachable, pgvector extension loaded, and models ready."""
        from sqlalchemy import text

        db_ok = ping()
        vector_ok = False
        if db_ok:
            try:
                with get_engine().connect() as conn:
                    vector_ok = bool(conn.execute(text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")).scalar())
            except Exception:
                vector_ok = False
        body = {"database": db_ok, "vector_store": vector_ok, "models": _state["models_ready"]}
        ok = db_ok and vector_ok and (_state["models_ready"] or settings.environment == "test")
        return JSONResponse({"status": "ready" if ok else "starting", **body}, status_code=200 if ok else 503)

    @app.get("/metrics", include_in_schema=False)
    def metrics(request: Request) -> Response:
        if settings.metrics_token and request.headers.get("authorization") != f"Bearer {settings.metrics_token}":
            raise HTTPException(status_code=401, detail="Metrics token required.")
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)

    app.include_router(auth_routes.router)
    app.include_router(documents.router)
    app.include_router(query.router)
    app.include_router(workspace.router)

    # Optional single-container mode: serve the built React app from the API origin.
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/") or full_path.startswith("health/"):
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
        return JSONResponse({"name": "AI Research Assistant API", "docs": "/api/docs", "health": "/api/health"})

    return app
