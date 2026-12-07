from eval import evaluate


def test_rank_metrics():
    ranked = ["b.txt", "a.txt", "c.txt"]
    assert evaluate.reciprocal_rank(ranked, "a.txt") == 0.5
    assert evaluate.reciprocal_rank(ranked, "z.txt") == 0.0
    assert evaluate.hit_at_k(ranked, "a.txt", 1) == 0.0
    assert evaluate.hit_at_k(ranked, "a.txt", 3) == 1.0


def test_keyword_recall_and_citations():
    assert evaluate.keyword_recall(["pgvector uses <=> for cosine"], ["<=>", "cosine", "hnsw"]) == 2 / 3
    assert evaluate.keyword_recall([], []) == 1.0
    answer = "Fact [Source: a.txt (Chunk 1)] and [Source: x.txt (Chunk 2)]"
    assert evaluate.citation_precision(answer, ["a.txt"]) == 0.5
    assert evaluate.citation_precision("no cites", ["a.txt"]) is None
    assert evaluate.is_refusal("I cannot find the answer to this question in the uploaded documents.")


def test_summary_ignores_unanswerable_cases():
    rows = [
        {"expected_source": "a", "hit@1": 1.0, "hit@3": 1.0, "hit@5": 1.0, "rr": 1.0, "keyword_recall": 1.0, "latency_ms": 10},
        {"expected_source": "b", "hit@1": 0.0, "hit@3": 1.0, "hit@5": 1.0, "rr": 0.5, "keyword_recall": 0.5, "latency_ms": 20},
        {"expected_source": None, "latency_ms": 30},
    ]
    s = evaluate.summarise(rows)
    assert s["answerable"] == 2 and s["hit@1"] == 0.5 and s["mrr"] == 0.75


def test_end_to_end_retrieval_eval_runs(tmp_path, monkeypatch):
    monkeypatch.setattr(evaluate, "RESULTS_DIR", tmp_path)
    assert evaluate.main(["--configs", "semantic", "hybrid", "--min-hit-at-5", "0.5"]) == 0
    assert (tmp_path / "latest.md").read_text().startswith("# Evaluation results")
