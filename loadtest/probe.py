"""Single-user latency probe: median of N sequential calls per endpoint (no concurrency)."""

import statistics
import sys
import time

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:7860"
N = int(sys.argv[2]) if len(sys.argv) > 2 else 5


def main() -> None:
    c = httpx.Client(base_url=BASE, timeout=120)
    tok = c.post("/api/auth/guest", json={}).json()["access_token"]
    c.headers["Authorization"] = f"Bearer {tok}"
    sid = c.post("/api/sessions", json={"title": "probe"}).json()["session"]["id"]
    calls = {
        "documents": lambda: c.get("/api/documents"),
        "sessions": lambda: c.get("/api/sessions"),
        "analytics": lambda: c.get("/api/analytics/history"),
        "search keyword": lambda: c.post("/api/search", json={"query": "HNSW recall", "mode": "keyword"}),
        "search semantic": lambda: c.post("/api/search", json={"query": "HNSW recall", "mode": "semantic"}),
        "search hybrid": lambda: c.post("/api/search", json={"query": "HNSW recall", "mode": "hybrid"}),
        "sql": lambda: c.post("/api/sql", json={"sql": "SELECT provider, COUNT(*) FROM ds_model_benchmarks GROUP BY provider"}),
        "query (single-pass)": lambda: c.post("/api/query", json={"question": "What is pgvector?", "use_multi_agent": False}),
        "query (multi-agent)": lambda: c.post("/api/query", json={"question": "What is pgvector?", "session_id": sid}),
    }
    for name, fn in calls.items():
        times = []
        for _ in range(N):
            t = time.perf_counter()
            r = fn()
            r.raise_for_status()
            times.append((time.perf_counter() - t) * 1000)
        print(f"{name:<22} median={statistics.median(times):8.1f} ms  min={min(times):8.1f} ms")


if __name__ == "__main__":
    main()
