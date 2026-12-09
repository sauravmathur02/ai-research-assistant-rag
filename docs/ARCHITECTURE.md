# Architecture and design decisions

## System overview

```mermaid
flowchart LR
    U[Browser] -->|HTTPS, static assets| CF[Cloudflare Pages<br/>React + Vite]
    U -->|"HTTPS JSON / SSE<br/>Bearer JWT"| API
    subgraph HF[Hugging Face Space - Docker, 2 vCPU / 16 GB]
        API[FastAPI + Uvicorn workers]
        API --> G[LangGraph agent graph]
        G --> R[Retriever<br/>MiniLM + cross-encoder]
        G --> S[SQL sandbox<br/>per-tenant SQLite, read-only]
        G --> L[LLM gateway<br/>cache, budget, retries]
    end
    API --> PG[(Neon Postgres<br/>pgvector + tsvector)]
    R --> PG
    S -->|load tenant blob| PG
    L -->|cache, counters| PG
    L --> GEM[Gemini API]
    G -.optional.-> DDG[DuckDuckGo]
    API -.-> OBS[Langfuse traces · Sentry errors · Prometheus /metrics]
```

## Request lifecycle (streaming question)

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant Q as Quotas (Postgres)
    participant G as LangGraph
    participant P as pgvector
    participant L as Gemini
    B->>A: POST /api/query/stream (Bearer JWT)
    A->>Q: rpm + daily quota (atomic upsert)
    A-->>B: 200 text/event-stream
    A->>G: run graph in worker thread
    G->>G: Planner (rewrite, intent, routing)
    G-->>B: event: step (Planner)
    G->>P: tenant-scoped KNN + full-text
    G-->>B: event: step (RAG Retriever)
    G->>L: synthesize (cache miss -> budget -> stream)
    L-->>G: tokens
    G-->>B: event: token ... token
    G->>G: Verifier (may loop back to Web Researcher)
    A->>P: persist message + agent_runs
    A-->>B: event: final (sources, trace, timings)
```

## Agent graph

```mermaid
flowchart TD
    START --> planner
    planner -->|need_rag| rag_retriever
    planner -->|need_sql only| sql_analyst
    planner -->|web only| web_researcher
    planner -->|nothing indexed| synthesizer
    rag_retriever -->|need_sql| sql_analyst
    rag_retriever -->|need_web| web_researcher
    rag_retriever --> synthesizer
    sql_analyst -->|need_web| web_researcher
    sql_analyst --> synthesizer
    web_researcher --> synthesizer
    synthesizer --> verifier
    verifier -->|weak local evidence, web enabled, first pass| web_researcher
    verifier --> END
```

## Data model

Every tenant-owned table has `user_id → users.id ON DELETE CASCADE`. Deleting a user (or the hourly
expired-guest sweep) removes all of their data in one statement.

| Table | Purpose |
|---|---|
| `users` | Guests (`expires_at` set) and registered accounts (argon2id hash) |
| `refresh_tokens` | SHA-256 of opaque refresh tokens, grouped in rotation families |
| `documents`, `chunks` | Document registry; chunk text, `vector(384)` embedding, generated `tsvector` (GIN) |
| `workspace_databases` | Each tenant's private SQLite file (uploaded CSV/SQLite datasets) as a blob |
| `datasets` | Registry of the tenant's `ds_*` tables |
| `chat_sessions`, `messages`, `agent_runs` | Chat history and per-agent latency telemetry |
| `rate_counters` | Fixed-window counters for rate limits and quotas |
| `llm_cache` | SHA-256(prompt) → response |

## Key decisions

### 1. Postgres + pgvector instead of ChromaDB
Free container hosts have ephemeral disks, so an embedded ChromaDB index would vanish on every restart.
Moving vectors into Neon Postgres gives durable storage, transactions (a document and its chunks are
written atomically), joins with tenant metadata, and one database to operate. Per-tenant corpora are
capped (10 docs for guests, 400 chunks each), so retrieval is an exact KNN over the tenant's rows
through the `(user_id, source_name)` index: 100% recall, ~60 ms p50 including embedding the query.
An HNSW index would be the next step past roughly 100k chunks per tenant; with selective tenant
filters it needs pgvector 0.8 iterative scans to avoid under-filled results.

### 2. Hybrid retrieval with optional cross-encoder reranking
Cosine similarity misses exact tokens (product codes, operators like `<=>`). Each candidate gets
`0.6·semantic + 0.4·keyword` overlap; keyword search mode uses Postgres full-text search (`tsvector`,
GIN, English stemming). The cross-encoder (`ms-marco-MiniLM-L-6-v2`) is behind a flag; the eval shows
what it costs in latency on this corpus (see README).

### 3. A SQL sandbox that can't reach shared data
Text-to-SQL means running model-written SQL. If user datasets lived in the shared Postgres, a missed
validation case could read another tenant's rows. Instead each tenant's datasets live in their own
SQLite file. A query runs against a temporary copy that also contains only that tenant's app tables,
and goes through four guards:
1. The statement must be a single `SELECT`/`WITH`, with no comments and no DDL, DML, `PRAGMA` or `ATTACH`.
2. The connection is opened with `mode=ro`, so writes fail even if the validator is bypassed. A test checks this.
3. Results are capped with an automatic `LIMIT 100`.
4. A SQLite progress handler stops runaway queries after 3 seconds.

### 4. Auth that works across origins without cookies
The frontend (`*.pages.dev`) and API (`*.hf.space`) are different sites, so third-party cookies are
unreliable. Access tokens are 15-minute HS256 JWTs sent as `Authorization: Bearer`. Refresh tokens
are opaque, stored only as SHA-256 hashes, and rotate on every use. Presenting an already-rotated
token revokes the whole family, which detects token theft. Guests are real users with an
`expires_at`; registering while signed in as a guest upgrades the same row, so their work is kept.

### 5. Limits stored in Postgres, not memory
Uvicorn runs several workers and a Space can restart, so in-memory counters would be wrong. Each limit
check is one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING count`. Rejected requests roll back
their increment. Limits:
- Per-IP auth throttling and a daily cap on guest creation per IP.
- Per-user requests per minute and daily questions.
- A global daily cap on calls that use the server's Gemini key. Users can supply their own key with
  `X-Gemini-Api-Key`. The key is never stored, and it bypasses the daily question quota.

### 6. LLM gateway
All model calls go through `src/llm.py`:
- A Postgres response cache keyed by SHA-256 of the prompt, which makes deterministic routing and
  intent calls free after the first time.
- The global budget check.
- Exponential backoff on 429 and 5xx errors.
- Prometheus counters and histograms, plus Langfuse generation spans.

`LLM_PROVIDER=fake` swaps in a deterministic, prompt-aware stub. CI and load tests use it to run the
whole pipeline without network access or quota. When Gemini is unavailable, users get the retrieved
passages instead of an error.

### 7. Streaming
`/api/query/stream` runs the graph in a worker thread and bridges LangGraph's `custom` and `updates`
stream modes to an asyncio queue. Server-Sent Events carry `step` (agent finished), `token`,
`reset`/`replace` (verifier retry or fallback), `final`, and `error`. A 15-second keep-alive comment
holds proxies open, and a client disconnect cancels the worker.

### 8. Prompt-injection hygiene
Retrieved chunks, SQL rows and web snippets are wrapped as data, and both answer prompts tell the
model to ignore instructions inside the evidence. Citations are parsed back out and scored in evaluation.

## Design Decisions & Trade-offs

- **Section/table-aware chunking & async deduplication**: `src/document_loader.py` and `src/chunker.py` preserve PDF page numbers, headings, and compact DOCX tables (`DEFAULT_CHUNK_SIZE=650`, overlap `120`) instead of naive fixed-size character splits. Uploads queued via `POST /api/documents/upload/async` compute SHA-256 hashes upfront (`src/ingest.py`) to skip duplicate re-embedding and persist job progress (`queued → parsing → chunking → indexing → ready | duplicate | failed`) in `ingestion_jobs`, avoiding request timeouts on free-tier CPU hosts.
- **Hybrid RRF vs. CPU Cross-Encoder throughput**: Combining dense `pgvector` cosine KNN with Postgres `tsvector` GIN full-text search via Reciprocal Rank Fusion (`hybrid_search_rrf`, `k=60`) lifts retrieval `Hit@1` from `0.92` (`0.948` MRR) to `1.00` (`1.000` MRR) at `61.5 ms` p50 latency over `eval/dataset.json`. Enabling CPU `ms-marco-MiniLM-L-6-v2` reranking adds ~537 ms per query (`598.4 ms` p50) and bottlenecks a 2 vCPU / 4 GB container under 50 concurrent users (`28 s` p50 / `39 s` p95 TTFT vs. `86 ms` p50 / `200 ms` p95 TTFT with `RERANKER_ENABLED=false`, 0 errors in both runs), so cross-encoder reranking stays behind `RERANKER_ENABLED`.
- **Dual-store tenant isolation**: Postgres enforces foreign-key cascading (`user_id → users.id ON DELETE CASCADE`) and `(user_id, source_name)` filtering on chunks and ingestion jobs, while tabular uploads stay inside isolated per-tenant SQLite workspaces (`workspace_databases`). Every model-generated SQL query runs against a temporary SQLite copy guarded by a lexer/AST `SELECT`/`WITH` validator, `sqlite3.Connection.set_authorizer`, `mode=ro` URI opening, `LIMIT 100`, and a 3s progress timeout (blocking `12/12` injection vectors in `eval/evaluate.py`).
- **Cold-start readiness & gateway resilience**: `/health/live` serves zero-dependency liveness while `/health/ready` verifies Postgres `SELECT 1`, `pgvector` extension availability, and loaded embedding/rerank models so keep-alive checks and `WakeUpScreen.jsx` avoid routing traffic to warming containers. Upstream Gemini failures trip a thread-safe circuit breaker (`failure_threshold=4`, `cooldown_seconds=45`) and drop cleanly to cited local passages.

## Observability
- **Logs**: JSON lines that include `request_id` (propagated from or returned in `X-Request-ID`) and `user_id`.
- **Metrics** at `/metrics` (optionally bearer-protected):
  - HTTP request counts and latency by route template.
  - LLM calls by purpose and outcome (ok, cache_hit, error), with latency.
  - Per-agent node latency, retrieval latency by mode.
  - Quota rejections, ingestion outcomes.
- **Tracing**: each question is a Langfuse trace containing an agent span per graph node, plus a
  generation span with prompt and output for every LLM call.
- **Errors**: Sentry, with personal data disabled.
- **Health**: `/api/health` is liveness and has no dependencies. `/api/ready` checks that the
  database is reachable and the models are loaded. CI's deploy job and the 12-hourly keep-alive poll it.

## Scaling path beyond the free tier
- **More concurrent LLM-bound requests**: move graph execution to async nodes, or a task queue, so
  that slow Gemini calls don't hold threads.
- **Bigger corpora**: add an HNSW index with iterative scans, and move embeddings to a batch worker.
- **Read replicas**: Neon branches, read endpoints.
- **Faster quota checks under load**: replace the Postgres rate counters with Redis (Upstash free tier),
  which cuts one round trip from every request.
