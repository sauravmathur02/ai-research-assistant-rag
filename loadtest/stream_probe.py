"""Print SSE event timings for one streamed question (diagnoses slow or stalled streams)."""

import sys
import time

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:7860"
QUESTION = sys.argv[2] if len(sys.argv) > 2 else "Compare pgvector and ChromaDB for a multi-tenant app"

c = httpx.Client(base_url=BASE, timeout=180)
c.headers["Authorization"] = "Bearer " + c.post("/api/auth/guest", json={}).json()["access_token"]
start = time.perf_counter()
tokens = 0
with c.stream("POST", "/api/query/stream", json={"question": QUESTION}) as r:
    print("status", r.status_code)
    for line in r.iter_lines():
        if line.startswith("event: "):
            ev = line[7:]
            if ev == "token":
                tokens += 1
                if tokens in (1, 2, 5, 20):
                    print(f"{time.perf_counter() - start:6.2f}s token #{tokens}")
            else:
                print(f"{time.perf_counter() - start:6.2f}s {ev}")
print(f"done in {time.perf_counter() - start:.2f}s, {tokens} token events")
