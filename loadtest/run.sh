#!/usr/bin/env bash
# Reproducible load test: production image capped at 2 vCPU / 4 GB next to pgvector, 50 users for 3 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."

USERS="${USERS:-50}"
DURATION="${DURATION:-3m}"

docker network create ara-load >/dev/null 2>&1 || true
docker rm -f ara-load-db ara-load-api >/dev/null 2>&1 || true
docker run -d --name ara-load-db --network ara-load -e POSTGRES_USER=ara -e POSTGRES_PASSWORD=ara -e POSTGRES_DB=ara pgvector/pgvector:pg16 >/dev/null
until docker exec ara-load-db pg_isready -U ara -d ara >/dev/null 2>&1; do sleep 1; done

docker build -t ara-api:local .
docker run -d --name ara-load-api --network ara-load -p 7860:7860 --cpus 2 --memory 4g \
  -e DATABASE_URL=postgresql+psycopg://ara:ara@ara-load-db:5432/ara \
  -e JWT_SECRET=load-test-secret-load-test-secret-0123456789 \
  -e LLM_PROVIDER=fake -e FAKE_LLM_LATENCY_MS=300 -e RERANKER_ENABLED=true -e WEB_CONCURRENCY=2 \
  -e GUEST_DAILY_QUERIES=100000 -e REQUESTS_PER_MINUTE=100000 -e AUTH_ATTEMPTS_PER_MINUTE=100000 \
  -e GUEST_CREATIONS_PER_IP_PER_DAY=100000 -e LOG_LEVEL=WARNING \
  ara-api:local >/dev/null
until curl -fsS http://localhost:7860/api/ready >/dev/null 2>&1; do sleep 2; done

mkdir -p loadtest/results
locust -f loadtest/locustfile.py --host http://localhost:7860 --headless \
  -u "$USERS" -r 5 -t "$DURATION" --csv loadtest/results/run --html loadtest/results/report.html --only-summary
