# Evaluation results (2026-12-07)

Retrieval over the demo corpus (`sample_data/`), labelled set `eval/dataset.json`.

| Config | Hit@1 | Hit@3 | Hit@5 | MRR | Keyword recall@5 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|
| semantic | 0.92 | 0.96 | 0.96 | 0.938 | 0.96 | 56.0 | 64.5 |
| hybrid | 1.00 | 1.00 | 1.00 | 1.000 | 0.97 | 61.4 | 69.5 |
| hybrid+rerank | 1.00 | 1.00 | 1.00 | 1.000 | 0.97 | 82.8 | 103.7 |
