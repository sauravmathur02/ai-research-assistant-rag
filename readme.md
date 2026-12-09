# AI Research Assistant

A Multi-Tenant, Multi-Agent Retrieval-Augmented Generation (RAG) & SQL Analytics Platform built with React 19, Vite, FastAPI, LangGraph, PostgreSQL (`pgvector`), Sentence Transformers, and Google Gemini.

## Overview

AI Research Assistant lets guests and registered users upload documents (`PDF`, `DOCX`, `TXT`) and structured datasets (`CSV`, `SQLite`), run hybrid semantic + full-text search, query their data with a read-only Text-to-SQL sandbox, stream multi-agent answers over Server-Sent Events (SSE), and inspect execution traces and grounded citations.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full system architecture and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the free-tier production setup (Hugging Face Spaces + Neon Postgres + Cloudflare Pages).

---

## Features

### LangGraph Multi-Agent Workflow
* **Planner Agent**: Rewrites follow-up questions into standalone queries, detects comparison/SQL intent, and routes across retrieval, SQL, and web tools.
* **RAG Retriever Agent**: Tenant-scoped hybrid search (`pgvector` cosine similarity + Postgres `tsvector` GIN full-text search) with optional cross-encoder reranking (`ms-marco-MiniLM-L-6-v2`).
* **SQL Analyst Agent**: Read-only Text-to-SQL (`mode=ro`, single `SELECT`/`WITH` validation, 100-row cap, 3s timeout) with automatic self-correction against per-tenant SQLite workspaces.
* **Web Researcher Agent**: Optional DuckDuckGo (`ddgs`) fallback when local evidence is insufficient.
* **Synthesizer & Verifier Agents**: Streams cited answers token-by-token via SSE and retries via web search once if local evidence is weak.

### Workspace UI (React 19 + TypeScript + Vite)
* **Landing & About**: Public showcase with live server health indicator, offline interactive preview, workflow diagram, benchmarks, and FAQ.
* **Chat & Inspector**: Multi-turn sessions with streaming agent chips, inline `[1]` citation links, answer feedback, Markdown export, and a live Inspector showing per-agent latency, rewritten queries, retrieved chunks, and SQL.
* **Knowledge**: Upload and preview documents/datasets with duplicate detection and per-tenant limits.
* **Explore (Search & SQL)**: Direct `Hybrid` / `Semantic` / `Keyword` search with highlighted term matches and score breakdowns, plus a schema browser and read-only SQL editor.
* **Insights**: Workspace query volume and per-agent latency analytics.
* **Auth & Quotas**: Guest sessions (`72h` TTL, upgradeable to registered accounts), rotating refresh tokens, Postgres-backed rate/quota counters, and optional browser-tab-only BYO Gemini API key (`X-Gemini-Api-Key`).

---

## Tech Stack

* **Frontend**: React 19, TypeScript, Vite, `react-markdown` + `remark-gfm`, `lucide-react`, Vitest, Playwright
* **Backend**: FastAPI, Uvicorn, Pydantic Settings, SQLAlchemy 2, Alembic, LangGraph, Pandas, `ddgs`
* **Database & Vectors**: PostgreSQL 16 + `pgvector` + `tsvector` (plus isolated per-tenant SQLite sandboxes)
* **AI & Retrieval**: `sentence-transformers` (`all-MiniLM-L6-v2`, `ms-marco-MiniLM-L-6-v2`), Google Gemini (`gemini-2.5-flash-lite`) with offline `LLM_PROVIDER=fake` mode
* **Observability**: JSON structured logging (`X-Request-ID`), Prometheus `/metrics`, Sentry, Langfuse

---

## Local Setup & Run

### Option 1: Docker Compose (Recommended)
```bash
cp .env.example .env   # add GEMINI_API_KEY (or set LLM_PROVIDER=fake for offline mode)
docker compose up --build
```
Open `http://localhost:7860` (API docs at `http://localhost:7860/api/docs`).

### Option 2: Local Python + Node Development

1. **Start PostgreSQL (`pgvector`):**
   ```bash
   docker compose up -d db
   ```
2. **Backend environment, migrations, and demo seed:**
   ```bash
   python -m venv .venv
   # Windows: .venv\Scripts\activate   |   Linux/macOS: source .venv/bin/activate
   pip install -r requirements-dev.txt
   cp .env.example .env
   alembic upgrade head
   python -m src.cli seed
   ```
3. **Run backend + frontend:**
   ```bash
   # Single-server mode (after `cd frontend && npm ci && npm run build`):
   uvicorn api:app --host 0.0.0.0 --port 7860

   # Or hot-reload dev mode (Terminal 1 + Terminal 2):
   uvicorn api:app --reload --port 7860
   cd frontend && npm install && npm run dev   # http://localhost:5173 proxies /api -> :7860
   ```

---

## Tests, Linting & Evaluation

```bash
# Ensure test database exists:
docker compose exec db psql -U ara -d ara -c "CREATE DATABASE ara_test;"

# Backend lint, typecheck, migrations, tests & retrieval quality gate:
ruff check src tests api.py eval loadtest
ruff format --check src tests api.py eval loadtest
mypy
pytest --cov --cov-report=term --cov-fail-under=80
python -m eval.evaluate --min-hit-at-5 0.9 --min-mrr 0.85

# Frontend checks:
cd frontend
npm run typecheck
npm test
npm run build
npm run e2e   # against running server on http://127.0.0.1:7860
```
