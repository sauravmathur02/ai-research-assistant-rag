"""Retrieval and generation evaluation harness.

Usage:
    python -m eval.evaluate                         # retrieval metrics for all configs
    python -m eval.evaluate --generation            # also score answers (needs GEMINI_API_KEY)
    python -m eval.evaluate --min-hit-at-5 0.85 --min-mrr 0.7   # CI quality gate (exit 1 on regression)

Retrieval metrics are computed against a labelled dataset (eval/dataset.json) over the demo
corpus (sample_data/). Each run uses a throwaway tenant that is deleted afterwards.
"""

import argparse
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import os
from pathlib import Path
import re
import statistics
import sys
import time

from src.config import get_settings
from src.db import session_scope
from src.models import User
from src.workspace import SAMPLE_DIR, _NamedBytesIO

EVAL_DIR = Path(__file__).resolve().parent
RESULTS_DIR = EVAL_DIR / "results"
CONFIGS = ("semantic", "hybrid", "hybrid+rerank")


@dataclass
class RetrievalCase:
    question: str
    expected_source: str | None
    keywords: list[str]


def load_dataset(path: Path = EVAL_DIR / "dataset.json") -> list[RetrievalCase]:
    return [RetrievalCase(**item) for item in json.loads(path.read_text(encoding="utf-8"))]


# --- Metrics ---------------------------------------------------------------------------
def reciprocal_rank(ranked_sources: list[str], expected: str) -> float:
    for i, src in enumerate(ranked_sources, start=1):
        if src == expected:
            return 1.0 / i
    return 0.0


def hit_at_k(ranked_sources: list[str], expected: str, k: int) -> float:
    return 1.0 if expected in ranked_sources[:k] else 0.0


def keyword_recall(texts: list[str], keywords: list[str]) -> float:
    if not keywords:
        return 1.0
    blob = " ".join(texts).lower()
    return sum(1 for kw in keywords if kw.lower() in blob) / len(keywords)


def citation_precision(answer: str, retrieved_sources: list[str]) -> float | None:
    """Share of [Source: X (Chunk N)] citations that point at a retrieved document."""
    cited = re.findall(r"\[Source:\s*([^\]]+?)\s*\(Chunk\s*\d+\)\]", answer)
    if not cited:
        return None
    return sum(1 for c in cited if c.strip() in retrieved_sources) / len(cited)


def is_refusal(answer: str) -> bool:
    return "cannot find the answer" in answer.lower()


def summarise(rows: list[dict]) -> dict:
    answerable = [r for r in rows if r["expected_source"]]

    def mean(key: str, items: list[dict]) -> float:
        vals = [r[key] for r in items if r.get(key) is not None]
        return round(statistics.fmean(vals), 4) if vals else 0.0

    latencies = sorted(r["latency_ms"] for r in rows)
    return {
        "cases": len(rows),
        "answerable": len(answerable),
        "hit@1": mean("hit@1", answerable),
        "hit@3": mean("hit@3", answerable),
        "hit@5": mean("hit@5", answerable),
        "mrr": mean("rr", answerable),
        "keyword_recall@5": mean("keyword_recall", answerable),
        "p50_latency_ms": round(latencies[len(latencies) // 2], 1) if latencies else 0.0,
        "p95_latency_ms": round(latencies[int(len(latencies) * 0.95) - 1], 1) if latencies else 0.0,
    }


# --- Runner ----------------------------------------------------------------------------
def _setup_tenant() -> str:
    from src.ingest import ingest_document_with_status

    with session_scope() as s:
        user = User(display_name="eval", is_guest=True)
        s.add(user)
        s.flush()
        user_id = user.id
    for path in sorted(SAMPLE_DIR.glob("*.txt")):
        ingest_document_with_status(user_id, _NamedBytesIO(path.read_bytes(), path.name), skip_duplicates=False)
    return user_id


def _teardown_tenant(user_id: str) -> None:
    from src.auth import delete_user

    delete_user(user_id)


def run_retrieval(user_id: str, cases: list[RetrievalCase], config: str) -> list[dict]:
    from src.rag import retrieve_relevant_chunks
    from src.search import search_knowledge_base

    os.environ["RERANKER_ENABLED"] = "true" if config == "hybrid+rerank" else "false"
    get_settings.cache_clear()
    rows = []
    for case in cases:
        start = time.perf_counter()
        if config == "semantic":
            hits = search_knowledge_base(user_id, case.question, mode="semantic", top_k=5)["results"]
        else:
            hits, _ = retrieve_relevant_chunks(user_id, case.question)
        latency_ms = (time.perf_counter() - start) * 1000
        ranked = [h["source"] for h in hits]
        row = {
            "question": case.question,
            "expected_source": case.expected_source,
            "ranked_sources": ranked,
            "latency_ms": round(latency_ms, 1),
        }
        if case.expected_source:
            row |= {
                "hit@1": hit_at_k(ranked, case.expected_source, 1),
                "hit@3": hit_at_k(ranked, case.expected_source, 3),
                "hit@5": hit_at_k(ranked, case.expected_source, 5),
                "rr": reciprocal_rank(ranked, case.expected_source),
                "keyword_recall": keyword_recall([h["content"] for h in hits[:5]], case.keywords),
            }
        rows.append(row)
    return rows


def run_generation(user_id: str, cases: list[RetrievalCase]) -> dict:
    from src.rag import ask_question

    rows = []
    for case in cases:
        answer, sources, ret_t, gen_t, _q, stats = ask_question(user_id, case.question)
        retrieved = [s["source"] for s in sources]
        rows.append(
            {
                "question": case.question,
                "answerable": bool(case.expected_source),
                "refused": is_refusal(answer),
                "citation_precision": citation_precision(answer, retrieved),
                "cited_expected": bool(case.expected_source and f"[Source: {case.expected_source}" in answer),
                "keyword_recall": keyword_recall([answer], case.keywords) if case.expected_source else None,
                "fallback_used": stats.get("fallback_used", False),
                "latency_s": round(ret_t + gen_t, 3),
            }
        )
    ok = [r for r in rows if not r["fallback_used"]]
    answerable = [r for r in ok if r["answerable"]]
    unanswerable = [r for r in ok if not r["answerable"]]
    cps = [r["citation_precision"] for r in answerable if r["citation_precision"] is not None]
    return {
        "rows": rows,
        "summary": {
            "llm_runs": len(ok),
            "fallback_runs": len(rows) - len(ok),
            "citation_precision": round(statistics.fmean(cps), 4) if cps else None,
            "expected_source_cited": round(statistics.fmean(r["cited_expected"] for r in answerable), 4) if answerable else None,
            "answer_keyword_recall": round(statistics.fmean(r["keyword_recall"] for r in answerable), 4) if answerable else None,
            "correct_refusals": round(statistics.fmean(r["refused"] for r in unanswerable), 4) if unanswerable else None,
            "false_refusals": round(statistics.fmean(r["refused"] for r in answerable), 4) if answerable else None,
        },
    }


def render_markdown(summaries: dict[str, dict], generation: dict | None) -> str:
    lines = [
        f"# Evaluation results ({datetime.now(UTC).strftime('%Y-%m-%d')})",
        "",
        "Retrieval over the demo corpus (`sample_data/`), labelled set `eval/dataset.json`.",
        "",
        "| Config | Hit@1 | Hit@3 | Hit@5 | MRR | Keyword recall@5 | p50 ms | p95 ms |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for name, s in summaries.items():
        lines.append(
            f"| {name} | {s['hit@1']:.2f} | {s['hit@3']:.2f} | {s['hit@5']:.2f} | {s['mrr']:.3f} | "
            f"{s['keyword_recall@5']:.2f} | {s['p50_latency_ms']} | {s['p95_latency_ms']} |"
        )
    if generation:
        g = generation["summary"]
        lines += ["", "## Generation", "", "| Metric | Value |", "|---|---|"]
        lines += [f"| {k} | {v} |" for k, v in g.items()]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--configs", nargs="+", default=list(CONFIGS), choices=CONFIGS)
    parser.add_argument("--generation", action="store_true", help="Also evaluate generated answers (uses the LLM).")
    parser.add_argument("--min-hit-at-5", type=float, default=None)
    parser.add_argument("--min-mrr", type=float, default=None)
    parser.add_argument("--gate-config", default="hybrid", choices=CONFIGS)
    args = parser.parse_args(argv)

    cases = load_dataset()
    user_id = _setup_tenant()
    try:
        summaries, details = {}, {}
        for config in args.configs:
            rows = run_retrieval(user_id, cases, config)
            summaries[config] = summarise(rows)
            details[config] = rows
            print(f"{config:>14}: {summaries[config]}")
        generation = run_generation(user_id, cases) if args.generation else None
    finally:
        _teardown_tenant(user_id)

    RESULTS_DIR.mkdir(exist_ok=True)
    (RESULTS_DIR / "latest.json").write_text(
        json.dumps({"summaries": summaries, "details": details, "generation": generation}, indent=2), encoding="utf-8"
    )
    (RESULTS_DIR / "latest.md").write_text(render_markdown(summaries, generation), encoding="utf-8")
    print(f"Results written to {RESULTS_DIR}")

    gate = summaries.get(args.gate_config)
    failures = []
    if gate and args.min_hit_at_5 is not None and gate["hit@5"] < args.min_hit_at_5:
        failures.append(f"hit@5 {gate['hit@5']} < {args.min_hit_at_5}")
    if gate and args.min_mrr is not None and gate["mrr"] < args.min_mrr:
        failures.append(f"MRR {gate['mrr']} < {args.min_mrr}")
    if failures:
        print("QUALITY GATE FAILED: " + "; ".join(failures), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
