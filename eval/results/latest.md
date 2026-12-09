# Evaluation results (2026-12-09)

Retrieval over the demo corpus (`sample_data/`), labelled set `eval/dataset.json`.

| Config | Hit@1 | Hit@3 | Hit@5 | MRR | Keyword recall@5 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|
| semantic | 0.92 | 0.96 | 0.96 | 0.938 | 0.96 | 60.9 | 67.0 |
| hybrid | 1.00 | 1.00 | 1.00 | 1.000 | 0.97 | 61.8 | 65.4 |
| hybrid+rerank | 1.00 | 1.00 | 1.00 | 1.000 | 0.97 | 393.5 | 466.8 |
