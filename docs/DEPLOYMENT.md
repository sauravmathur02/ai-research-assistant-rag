# Deployment guide (free tier, no credit card)

| Piece | Service | Free-tier notes |
|---|---|---|
| API (Docker) | Hugging Face Spaces, CPU basic | 2 vCPU, 16 GB RAM. Sleeps after about 48 h idle (the keep-alive workflow pings every 12 h). Cold start about 1 minute. |
| Database | Neon Postgres | 0.5 GB storage, pgvector included. Compute suspends when idle and wakes in under a second. |
| Frontend | Cloudflare Pages | Unlimited static bandwidth. |
| Bot check | Cloudflare Turnstile | Free, optional. |
| LLM | Google Gemini API (AI Studio key) | Free-tier rate limits. Protected by the global daily cap and per-user quotas. |
| Tracing / errors | Langfuse Cloud Hobby, Sentry Developer | Optional. |
| CI/CD | GitHub Actions | Free for public repos. |

None of these needs a payment method.

## 1. Neon
1. Create a project at <https://neon.tech>, region close to you.
2. **Dashboard → Connection details** → enable **Pooled connection** and copy the URL.
   It looks like `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`.
3. Nothing else: the container runs `alembic upgrade head` on start, which also runs
   `CREATE EXTENSION IF NOT EXISTS vector`.

## 2. Hugging Face Space (API)
1. <https://huggingface.co/new-space>. Choose SDK **Docker** with the **Blank** template, hardware **CPU basic (free)**, and visibility **Public**.
2. **Settings → Variables and secrets**, add as *secrets*:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Neon pooled URL from step 1 |
   | `JWT_SECRET` | `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
   | `GEMINI_API_KEY` | from <https://aistudio.google.com/app/apikey> |
   | `CORS_ORIGINS` | `https://<your-project>.pages.dev` |
   | `TURNSTILE_SECRET` | optional |
   | `SENTRY_DSN`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` | optional |
   | `METRICS_TOKEN` | optional, protects `/metrics` |

   Optional *variables*: `RERANKER_ENABLED=true`, `WEB_CONCURRENCY=2`, `GLOBAL_DAILY_LLM_CALLS=900`.
3. Create a write token at <https://huggingface.co/settings/tokens> (used by GitHub Actions).
4. After the first deploy, the API is at `https://<user>-<space>.hf.space` (docs at `/api/docs`).

## 3. Cloudflare Pages (frontend)
1. **Workers & Pages → Create → Pages → Direct upload**, and give the project a name (for example `ai-research-assistant`).
   GitHub Actions does the uploads from then on.
2. Create an API token with the **Cloudflare Pages: Edit** permission, and note your **Account ID**.
3. Optional Turnstile: **Turnstile → Add site**, domain `<project>.pages.dev`. Save the site key and the secret.

## 4. GitHub repository secrets
**Settings → Secrets and variables → Actions**:

| Secret | Example |
|---|---|
| `HF_TOKEN` | `hf_...` (write) |
| `HF_SPACE` | `your-user/ai-research-assistant-api` |
| `CLOUDFLARE_API_TOKEN` | Pages:Edit token |
| `CLOUDFLARE_ACCOUNT_ID` | `abc123...` |
| `CF_PAGES_PROJECT` | `ai-research-assistant` |
| `VITE_API_BASE_URL` | `https://your-user-ai-research-assistant-api.hf.space` |
| `VITE_TURNSTILE_SITE_KEY` | optional |

Create a GitHub environment named `production`. You can add yourself as a required reviewer for manual approval.

## 5. Ship
Push to `main`:
1. **CI** runs lint, type checks, migrations, tests, the retrieval quality gate, the frontend build and the Docker build.
2. **Deploy** pushes the repo to the Space, waits for `/api/ready`, then builds and uploads the frontend.

To redeploy without a code change, run **Actions → Deploy → Run workflow**.

## Operations
- **Logs**: open the Space, then **Logs**. They're JSON lines, so filter by `request_id`.
- **Migrations**: add a migration with `alembic revision --autogenerate -m "..."`. It's applied on the next deploy.
- **Cleanup**: the API purges expired guests, tokens, caches and counters every hour. To run it by hand, use `python -m src.cli maintenance`.
- **Storage**: each guest workspace is about 1–2 MB. Neon's 0.5 GB comfortably holds a few hundred active workspaces.
- **Rollback**: revert the commit on `main`, or push an older commit to the Space repo.
