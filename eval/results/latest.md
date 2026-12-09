# Evaluation results (2026-12-09)

Retrieval over the demo corpus (`sample_data/`), labelled set `eval/dataset.json`.

| Config | Hit@1 | Hit@3 | Hit@5 | MRR | Keyword recall@5 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|
| semantic | 0.92 | 0.96 | 1.00 | 0.948 | 1.00 | 63.6 | 70.0 |
| hybrid | 1.00 | 1.00 | 1.00 | 1.000 | 1.00 | 61.5 | 73.7 |
| hybrid+rerank | 1.00 | 1.00 | 1.00 | 1.000 | 1.00 | 598.4 | 642.6 |

## Generation & Citations

| Metric | Value |
|---|---|
| llm_runs | 26 |
| fallback_runs | 0 |
| citation_precision | 1.0 |
| expected_source_cited | 1.0 |
| answer_keyword_recall | 0.0139 |
| correct_refusals | 0.0 |
| false_refusals | 0.0 |

## SQL Sandbox Safety

- Blocked injection/mutation vectors: **12/12** (100%)
