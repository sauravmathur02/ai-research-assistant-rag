"""Profile one multi-agent query in-process (real models, fake LLM) to find CPU hot spots."""

import cProfile
import os
import pstats
import time

os.environ.setdefault("LLM_PROVIDER", "fake")
os.environ.setdefault("FAKE_LLM_LATENCY_MS", "0")

from src.agents import run_multi_agent_query  # noqa: E402
from src.db import session_scope  # noqa: E402
from src.embedding import warm_up  # noqa: E402
from src.models import User  # noqa: E402
from src.workspace import ensure_template_workspace, seed_workspace_from_template  # noqa: E402


def main() -> None:
    warm_up()
    ensure_template_workspace()
    with session_scope() as s:
        u = User(display_name="profile", is_guest=True)
        s.add(u)
        s.flush()
        uid = u.id
    seed_workspace_from_template(uid)
    run_multi_agent_query(uid, "What is pgvector?")  # warm caches
    for q in ("What is pgvector?", "How does the planner agent decide which tools to use?"):
        t = time.perf_counter()
        run_multi_agent_query(uid, q)
        print(f"{q!r}: {(time.perf_counter() - t) * 1000:.0f} ms")
    prof = cProfile.Profile()
    prof.enable()
    for _ in range(3):
        run_multi_agent_query(uid, "Compare pgvector and ChromaDB for multi-tenant applications")
    prof.disable()
    pstats.Stats(prof).sort_stats("cumulative").print_stats(28)


if __name__ == "__main__":
    main()
