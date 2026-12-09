// Single source of truth for everything the landing and About pages claim.
// Keep these numbers in sync with eval/results/latest.md and loadtest/ results.

export const PROJECT = {
  name: 'AI Research Assistant',
  tagline: 'Ask questions across your documents and data.',
  summary:
    'A multi-agent RAG system. A planner reads each question, sends it to document retrieval, SQL or web search, and streams back an answer with citations you can check.',
  githubUrl: 'https://github.com/sauravmathur02/ai-research-assistant-rag',
  linkedinUrl: '',
};

export const SAMPLE_FILES = ['rag_overview.txt', 'vector_databases.txt', 'llm_agents.txt', 'model_benchmarks.csv'];

export const METRICS = [
  {
    value: '1.00',
    label: 'Hit@1 with hybrid retrieval',
    detail: '24 labelled questions over the sample corpus (eval/dataset.json). Semantic-only scores 0.92.',
  },
  {
    value: '74',
    label: 'backend tests + frontend tests',
    detail: 'pytest against real Postgres + pgvector, Vitest for UI logic, a Playwright end-to-end test. All run in GitHub Actions.',
  },
  {
    value: '50',
    label: 'concurrent users, 0 errors',
    detail: 'Locust: 50 simulated users for 3 minutes, 882 requests, on a 2 vCPU container.',
  },
  {
    value: '₹0',
    label: 'hosting cost',
    detail: 'Hugging Face Spaces (API), Neon Postgres (data), Cloudflare Pages (UI). No card on file.',
  },
];

export const PIPELINE = [
  { name: 'Planner', text: 'Rewrites follow-ups, detects intent, picks tools' },
  { name: 'Retriever · SQL · Web', text: 'pgvector + full-text search, read-only SQL sandbox, DuckDuckGo' },
  { name: 'Synthesizer', text: 'Writes a grounded answer with citations, streamed token by token' },
  { name: 'Verifier', text: 'Checks the evidence and retries with web search when it is weak' },
];

export const FEATURES = [
  {
    title: 'Answers you can check',
    text: 'Every claim cites a document chunk. Click a citation to see the exact passage and its similarity score.',
  },
  {
    title: 'Questions over your data',
    text: 'Upload a CSV or SQLite file and ask in plain English. The SQL agent writes a read-only query and fixes it if it fails.',
  },
  {
    title: 'See how it works',
    text: 'The inspector shows each agent step with its latency, the rewritten query, the sources and the generated SQL.',
  },
];

export const STACK = [
  'FastAPI',
  'LangGraph',
  'PostgreSQL + pgvector',
  'SQLAlchemy + Alembic',
  'Gemini',
  'Sentence Transformers',
  'React 19 + Vite',
  'Server-Sent Events',
  'JWT auth',
  'Docker',
  'GitHub Actions',
  'Prometheus · Langfuse · Sentry',
];

export const DECISIONS = [
  {
    title: 'Postgres + pgvector instead of a local vector DB',
    text: 'Free hosts wipe their disks on restart. Vectors, metadata and chats live in one transactional database, and every row is scoped by user_id.',
  },
  {
    title: 'Hybrid retrieval with optional reranking',
    text: 'Cosine similarity misses exact terms, so scores blend semantic and keyword overlap. A cross-encoder reranker can be switched on.',
  },
  {
    title: 'A SQL sandbox that cannot reach shared data',
    text: "Each user's datasets are a private SQLite file opened read-only, with statement validation, a row cap and a 3-second time budget.",
  },
  {
    title: 'Rotating refresh tokens',
    text: 'Short-lived JWTs in headers (the UI and API are on different sites). Reusing a rotated refresh token revokes the whole token family.',
  },
  {
    title: 'Limits shared across instances',
    text: 'Rate limits, daily quotas and a global Gemini budget are atomic counters in Postgres, so they hold across workers and restarts.',
  },
  {
    title: 'An LLM gateway with graceful fallback',
    text: 'Prompt-hash cache, retries with backoff and tracing. If the model is unavailable, users still get the retrieved passages.',
  },
];

export const EVAL_ROWS = [
  { config: 'Semantic only', hit1: '0.92', hit5: '0.96', mrr: '0.938', p50: '56 ms' },
  { config: 'Hybrid', hit1: '1.00', hit5: '1.00', mrr: '1.000', p50: '61 ms' },
  { config: 'Hybrid + cross-encoder', hit1: '1.00', hit5: '1.00', mrr: '1.000', p50: '83 ms' },
];

export const LOAD_TEST = {
  summary: '50 simulated users for 3 minutes against the production Docker image capped at 2 vCPU: 882 requests, 0 errors.',
  caveat:
    'Under that load the container was CPU-bound by the local embedding and reranking models, so the median answer time rose to about 30 s. With one user, an answer takes about 0.5 s (with a simulated LLM).',
};

export const WORKFLOW_INPUTS = [
  {
    id: 'docs',
    title: 'PDF, DOCX & TXT',
    sub: '500–800 char overlapping chunks',
    detail: 'Uploaded documents are parsed, split with overlap, and embedded locally using all-MiniLM-L6-v2 (384-dim vectors).',
    badge: 'Ingest',
  },
  {
    id: 'sql',
    title: 'CSV & SQLite tables',
    sub: 'Per-user read-only SQL sandbox',
    detail: 'Structured files load into a private SQLite database per tenant with statement validation, row caps, and a 3s timeout.',
    badge: 'ds_*',
  },
  {
    id: 'hybrid',
    title: 'pgvector + full-text',
    sub: '0.6 semantic + 0.4 keyword',
    detail: 'Hybrid search combines pgvector cosine similarity with PostgreSQL tsvector GIN indexing and optional cross-encoder reranking.',
    badge: '1.00 Hit@1',
  },
  {
    id: 'web',
    title: 'Live web fallback',
    sub: 'DuckDuckGo when local context is weak',
    detail: 'If local retrieval yields weak evidence and web search is enabled, the Verifier triggers one Web Researcher retry pass.',
    badge: 'Optional',
  },
  {
    id: 'history',
    title: 'Follow-up rewriter',
    sub: 'Resolves pronouns across turns',
    detail: 'The Planner rewrites follow-up questions into standalone queries using recent turns before dispatching retrieval tools.',
    badge: 'LangGraph',
  },
];

export const SAMPLE_WORKSPACES = [
  {
    file: 'rag_overview.txt',
    kind: 'Document · 2.6 KB',
    title: 'RAG pipeline & failure modes',
    summary: 'Covers chunking trade-offs, MiniLM embeddings, hybrid search, cross-encoder reranking, and evaluation metrics.',
    tag: 'txt',
  },
  {
    file: 'vector_databases.txt',
    kind: 'Document · 2.2 KB',
    title: 'pgvector vs ChromaDB & HNSW',
    summary: 'Compares pgvector, ChromaDB, Qdrant, and FAISS across transactions, HNSW recall, and multi-tenant filtering.',
    tag: 'txt',
  },
  {
    file: 'llm_agents.txt',
    kind: 'Document · 2.2 KB',
    title: 'LangGraph multi-agent workflows',
    summary: 'Explains state-machine routing across Planner, Retriever, SQL Analyst, Synthesizer, and Verifier nodes.',
    tag: 'txt',
  },
  {
    file: 'model_benchmarks.csv',
    kind: 'SQL Dataset · 8 rows',
    title: 'LLM pricing & context windows',
    summary: 'Queryable table comparing Gemini, Llama, Mistral, Qwen, and Phi models across context length and token pricing.',
    tag: 'csv',
  },
];

export const SHOWCASE_SLIDES = [
  {
    id: 'search',
    title: 'Hybrid retrieval + reranking',
    description: 'Blends pgvector semantic similarity with Postgres full-text search and highlights exact matching terms.',
  },
  {
    id: 'sql',
    title: 'Read-only SQL Explorer',
    description: 'Ask plain-English questions or write SQL against uploaded CSV and SQLite tables inside a per-user sandbox.',
  },
  {
    id: 'citations',
    title: 'Grounded answers with citations',
    description: 'Every factual claim links directly to its document chunk so you can verify the exact passage and score.',
  },
  {
    id: 'traces',
    title: 'Live agent trace & latency insights',
    description: 'Inspect how the Planner routed your query and track per-agent timings across every conversation turn.',
  },
];

export const LANDING_FAQS = [
  {
    q: 'How does the multi-agent pipeline decide where to look?',
    a: 'Every question starts at the Planner node in LangGraph. It rewrites follow-ups into standalone queries, detects comparison or SQL intent, and routes across pgvector hybrid retrieval, the SQLite SQL sandbox, and optional DuckDuckGo web search before the Synthesizer and Verifier stream the final answer.',
  },
  {
    q: 'How are uploaded datasets kept isolated and safe from bad SQL?',
    a: 'Each tenant’s CSV and SQLite datasets are stored in a private SQLite database blob scoped to user_id. Queries run against a temporary read-only copy (mode=ro) after single-statement SELECT/WITH validation, an automatic 100-row cap, and a 3-second SQLite progress timeout.',
  },
  {
    q: 'Why does it use PostgreSQL + pgvector instead of an embedded vector DB?',
    a: 'Documents, 384-dimensional chunk embeddings, full-text tsvector indexes, chat history, and rate counters all live inside one transactional Postgres database scoped by user_id—so data stays consistent and survives container restarts.',
  },
  {
    q: 'Can I bring my own Gemini API key?',
    a: 'Yes. You can start as a guest using the shared demo quota or paste your own Gemini API key in the workspace account menu. User-supplied keys stay in your browser tab only (sent via X-Gemini-Api-Key), are never persisted on the server, and bypass the shared daily query cap.',
  },
  {
    q: 'What happens to guest workspaces and uploaded files?',
    a: 'Guest workspaces give you instant access with all 4 sample files pre-indexed and expire automatically after 72 hours. If you register or sign in while using a guest session, your existing documents, datasets, and chat history are preserved under your account.',
  },
  {
    q: 'Can I run the entire stack locally or self-host it?',
    a: 'Yes. The repository includes a Dockerfile, a docker-compose.yml stack with Postgres + pgvector, Alembic migrations, a deterministic fake LLM mode for offline testing, and GitHub Actions workflows for Hugging Face Spaces and Cloudflare Pages.',
  },
];
