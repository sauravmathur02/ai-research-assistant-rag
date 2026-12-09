"""Load test: realistic mixed traffic from concurrent guest users.

Run the API with ``LLM_PROVIDER=fake`` (a deterministic LLM with configurable latency) so the test
measures our backend - auth, pgvector retrieval, LangGraph orchestration, SQL sandbox, persistence -
without spending Gemini quota. ``loadtest/run.sh`` starts the production image capped at
2 vCPU / 4 GB (about a free Hugging Face CPU Space) next to pgvector and runs 50 users for 3 minutes.

Manual run:
    locust -f loadtest/locustfile.py --host http://localhost:7860 --headless \
        -u 50 -r 5 -t 3m --csv loadtest/results/run --html loadtest/results/report.html
"""

import random
import time

from locust import HttpUser, between, events, task

QUESTIONS = [
    "What is pgvector and which operator computes cosine distance?",
    "Compare pgvector and ChromaDB for multi-tenant applications",
    "How does the planner agent decide which tools to use?",
    "Why stream tokens with Server-Sent Events?",
    "What does a cross-encoder reranker do?",
    "What chunk size is a common default for RAG?",
]
SEARCHES = ["hybrid retrieval", "HNSW recall", "LangGraph state", "prompt injection", "rate limits"]
SQL = [
    "SELECT model, context_window_k FROM ds_model_benchmarks ORDER BY context_window_k DESC",
    "SELECT provider, COUNT(*) AS n FROM ds_model_benchmarks GROUP BY provider",
    "SELECT agent_name, COUNT(*) FROM agent_runs GROUP BY agent_name",
]


class ResearchUser(HttpUser):
    """One recruiter-like visitor: opens the app as a guest, browses, searches, and asks questions."""

    wait_time = between(1, 4)

    def on_start(self) -> None:
        res = self.client.post("/api/auth/guest", json={}, name="POST /api/auth/guest")
        res.raise_for_status()
        self.client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
        created = self.client.post("/api/sessions", json={"title": "load"}, name="POST /api/sessions")
        self.session_id = created.json()["session"]["id"]
        self.client.get("/api/documents", name="GET /api/documents")

    def _record(self, name: str, start: float, exc: Exception | None = None) -> None:
        events.request.fire(
            request_type="SSE",
            name=name,
            response_time=(time.perf_counter() - start) * 1000,
            response_length=0,
            exception=exc,
            context={},
        )

    @task(5)
    def ask_streaming(self) -> None:
        """Records two SSE metrics: time to first answer token, and time to the final event."""
        body = {"question": random.choice(QUESTIONS), "session_id": self.session_id}
        start = time.perf_counter()
        first_token = False
        with self.client.post(
            "/api/query/stream", json=body, stream=True, catch_response=True, name="POST /api/query/stream (headers)"
        ) as r:
            if r.status_code != 200:
                r.failure(f"status {r.status_code}")
                self._record("stream: complete", start, RuntimeError(f"status {r.status_code}"))
                return
            r.success()
            for line in r.iter_lines():
                if not first_token and line.startswith(b"event: token"):
                    first_token = True
                    self._record("stream: first token", start)
                elif line.startswith(b"event: final"):
                    self._record("stream: complete", start)
                    return
                elif line.startswith(b"event: error"):
                    self._record("stream: complete", start, RuntimeError("error event"))
                    return
            self._record("stream: complete", start, RuntimeError("stream ended without a final event"))

    @task(2)
    def ask_json(self) -> None:
        self.client.post("/api/query", json={"question": random.choice(QUESTIONS)}, name="POST /api/query")

    @task(4)
    def search(self) -> None:
        mode = random.choice(["hybrid", "semantic", "keyword"])
        self.client.post("/api/search", json={"query": random.choice(SEARCHES), "mode": mode}, name=f"POST /api/search [{mode}]")

    @task(2)
    def sql(self) -> None:
        self.client.post("/api/sql", json={"sql": random.choice(SQL)}, name="POST /api/sql")

    @task(3)
    def browse(self) -> None:
        self.client.get("/api/sessions", name="GET /api/sessions")
        self.client.get("/api/analytics/history", name="GET /api/analytics/history")


@events.quitting.add_listener
def _enforce_slo(environment, **_kwargs) -> None:
    """Fail the run (exit code 1) if the error rate exceeds 1%."""
    stats = environment.stats
    if stats.total.num_requests and stats.total.fail_ratio > 0.01:
        environment.process_exit_code = 1
