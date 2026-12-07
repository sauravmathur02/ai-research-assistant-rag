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
    value: '71',
    label: 'automated tests',
    detail: 'pytest against real Postgres + pgvector, run by GitHub Actions on every push, 84% coverage.',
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
