from pathlib import Path
from eval import evaluate


def test_evaluate_summary_excludes_fallback_from_faithfulness():
    results = [
        {
            "id": 1,
            "question": "Q1",
            "context_relevance": 0.8,
            "answer_faithfulness": 0.0,
            "retrieval_recall": 1.0,
            "retrieval_time_s": 0.05,
            "generation_time_s": 0.01,
            "total_latency_s": 0.06,
            "fallback_used": True,
            "error": None,
        },
        {
            "id": 2,
            "question": "Q2",
            "context_relevance": 0.6,
            "answer_faithfulness": 0.9,
            "retrieval_recall": 0.8,
            "retrieval_time_s": 0.05,
            "generation_time_s": 1.0,
            "total_latency_s": 1.05,
            "fallback_used": False,
            "error": None,
        },
    ]
    summary = evaluate.compute_summary(results)
    assert summary["llm_successful_runs"] == 1
    assert summary["fallback_runs"] == 1
    assert summary["avg_answer_faithfulness"] == 0.9
    assert summary["avg_retrieval_recall"] == 0.9

    summary_offline = evaluate.compute_summary([results[0]])
    assert summary_offline["llm_successful_runs"] == 0
    assert summary_offline["fallback_runs"] == 1
    assert summary_offline["avg_answer_faithfulness"] is None


def test_evaluate_run_marks_fallback(monkeypatch):
    benchmark = [
        {
            "doc_name": "doc.txt",
            "doc_text": "RAG retrieves chunks.",
            "question": "What does RAG do?",
            "expected_keywords": ["rag", "chunks"],
        }
    ]

    monkeypatch.setattr(
        evaluate,
        "ask_question",
        lambda q: (
            "[Warning] **Gemini API Error (Quota/Rate Limit Exceeded or Offline)**\n> RAG retrieves chunks.",
            [{"source": "doc.txt", "chunk_index": 0, "content": "RAG retrieves chunks.", "similarity": 90}],
            0.02,
            0.01,
            q,
            {"comparison_mode": False, "fallback_used": True},
        ),
    )

    results = evaluate.run_evaluation(benchmark)
    assert len(results) == 1
    assert results[0]["fallback_used"] is True
    assert results[0]["answer_faithfulness"] == 0.0
    assert results[0]["retrieval_recall"] == 1.0


def test_frontend_source_files_present():
    root = Path(__file__).resolve().parent.parent
    assert not (root / "app.py").exists()
    assert (root / "frontend" / "src" / "App.jsx").is_file()
    assert (root / "frontend" / "src" / "styles" / "theme.css").is_file()
