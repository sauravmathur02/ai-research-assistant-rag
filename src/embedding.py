"""Local sentence-transformer embeddings and optional cross-encoder reranking (lazy-loaded)."""

import threading
from typing import Any

from src.config import get_settings

_lock = threading.Lock()
_model: Any = None
_reranker: Any = None
_threads_configured = False


def _configure_threads() -> None:
    global _threads_configured
    if not _threads_configured:
        import torch

        torch.set_num_threads(max(1, get_settings().torch_threads))
        _threads_configured = True


def _get_model() -> Any:
    global _model
    if _model is None:
        with _lock:
            if _model is None:
                _configure_threads()
                from sentence_transformers import SentenceTransformer

                _model = SentenceTransformer(get_settings().embedding_model)
    return _model


def warm_up() -> None:
    """Load models at startup so the first user request doesn't pay the load cost."""
    _get_model().encode(["warm up"])
    if get_settings().reranker_enabled:
        _get_reranker()


def create_embeddings(chunks: list[str]) -> list[list[float]]:
    return _get_model().encode(chunks, batch_size=32, normalize_embeddings=True).tolist()


def _get_reranker() -> Any:
    global _reranker
    if _reranker is None:
        with _lock:
            if _reranker is None:
                _configure_threads()
                from sentence_transformers import CrossEncoder

                _reranker = CrossEncoder(get_settings().reranker_model)
    return _reranker


def rerank_scores(query: str, passages: list[str]) -> list[float]:
    """Return a relevance score in [0, 1] for each passage (sigmoid of cross-encoder logits)."""
    import math

    if not passages:
        return []
    logits = _get_reranker().predict([(query, p) for p in passages])
    return [1.0 / (1.0 + math.exp(-float(x))) for x in logits]
