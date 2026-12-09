#!/usr/bin/env sh
# Container entrypoint: migrate -> seed demo data -> serve.
set -eu

echo "[start] applying database migrations"
alembic upgrade head

echo "[start] seeding demo workspace"
python -m src.cli seed || echo "[start] seed failed; continuing without demo data"

echo "[start] starting API on port ${PORT:-7860} with ${WEB_CONCURRENCY:-2} worker(s)"
exec uvicorn api:app \
  --host 0.0.0.0 \
  --port "${PORT:-7860}" \
  --workers "${WEB_CONCURRENCY:-2}" \
  --proxy-headers \
  --forwarded-allow-ips '*' \
  --timeout-keep-alive 30
