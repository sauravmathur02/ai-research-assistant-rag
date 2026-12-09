# AI Research Assistant

A Multi-Tenant, Multi-Agent Retrieval-Augmented Generation (RAG) & SQL Analytics Platform built with React 19, TypeScript, Vite, FastAPI, LangGraph, PostgreSQL (`pgvector`), Sentence Transformers, and Google Gemini.

![AI Research Assistant end-to-end demo](docs/demo.gif)

## Measured Benchmarks & System Impact

| Benchmark / Gate | Result | Notes |
|---|---|---|
| **Retrieval Quality (`eval/dataset.json`)** | **1.00 Hit@1 · 1.000 MRR** | Hybrid RRF (`pgvector` + `tsvector` FTS) vs. `0.92 Hit@1` / `0.948 MRR` Semantic-only; `61.5 ms` p50 / `73.7 ms` p95 |
| **Cross-Encoder Rerank (`ms-marco-MiniLM-L-6-v2`)** | **1.00 Hit@1 · 1.000 MRR** | `598.4 ms` p50 / `642.6 ms` p95 single-query CPU retrieval (feature-flagged via `RERANKER_ENABLED`) |
| **Citation Groundedness (`--check-citations`)** | **1.00 (100%)** | Automated CI check verifying `[Source: ...]` citations map to retrieved context chunks |
| **SQL Sandbox Safety (`--check-sql-safety`)** | **12/12 (100%)** blocked | AST/lexer `SELECT`/`WITH` gate + SQLite `set_authorizer` + `mode=ro` + 100-row cap & 3s timeout |
| **Load Test: 50 Concurrent Users (RRF, 60s)** | **2,155 reqs · 37.4 req/s · 0% errors** | `2 vCPU / 4 GB` Docker (`LLM_PROVIDER=fake`): **`86 ms` p50 / `200 ms` p95 TTFT** (`SSE stream: first token`) |
| **Load Test: 50 Concurrent Users (+Rerank, 90s)** | **538 reqs · 5.9 req/s · 0% errors** | Shows CPU cross-encoder queue saturation (`28 s` p50 / `39 s` p95 TTFT), motivating toggle |

### Key Engineering Highlights
- Engineered a multi-tenant **Agentic RAG & Text-to-SQL** research platform (FastAPI, LangGraph, React 19 + TypeScript) featuring AST/authorizer-validated SQL sandboxing (**12/12** unsafe vectors blocked), SHA-256 deduplicated async document ingestion, sliding-window rate limits, and SSE streaming with live agent step traces.
- Improved retrieval `Hit@1` from **92% (`0.948` MRR)** to **100% (`1.000` MRR)** at `61.5 ms` p50 latency via section/table-aware chunking and hybrid `pgvector` + Postgres `tsvector` Reciprocal Rank Fusion with optional cross-encoder reranking, enforced by an automated CI regression gate (`citation_precision >= 1.0`).
- Instrumented per-stage latency telemetry (`route → retrieve → sql → synthesize → verify`), token/cost tracking, `/health/live` & `/health/ready` checks, and LLM circuit-breaker fallback, sustaining **50 concurrent users with 0% failures (`86 ms` p50 / `200 ms` p95 TTFT, `37.4 req/s`)** on a `2 vCPU / 4 GB` container under Locust load testing.

## Overview

AI Research Assistant lets visitors launch a zero-friction pre-seeded demo workspace or register an account to upload documents (`PDF`, `DOCX`, `TXT`) and structured datasets (`CSV`, `SQLite`), track async indexing progress, inspect extracted chunks, run hybrid semantic + full-text search, query datasets with a read-only Text-to-SQL sandbox, stream multi-agent answers over Server-Sent Events (SSE), and verify interactive citations and workspace telemetry.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full system architecture and design trade-offs, and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the free-tier production deployment guide (Hugging Face Spaces + Neon Postgres + Cloudflare Pages).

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
