import pytest

from src import llm
from src.config import get_settings


class _ApiError(Exception):
    def __init__(self, code):
        super().__init__(f"error {code}")
        self.code = code


@pytest.fixture
def gemini(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "server-key-0123456789")
    monkeypatch.setattr(llm.time, "sleep", lambda _s: None)
    get_settings.cache_clear()


def test_placeholder_keys_are_ignored(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    for value in ("your_gemini_api_key_here", "  ", "changeme", "your_key_x"):
        monkeypatch.setenv("GEMINI_API_KEY", value)
        get_settings.cache_clear()
        assert llm.is_api_configured() is False
    with llm.use_api_key("user-key-abcdefghijklmnop"):
        assert llm.is_api_configured() is True and llm.using_user_key()
    assert llm.using_user_key() is False


def test_cache_prevents_duplicate_provider_calls(gemini, monkeypatch):
    calls = []
    monkeypatch.setattr(llm, "_call_provider", lambda p, purpose: calls.append(p) or "cached answer")
    assert llm.generate_text("same prompt", purpose="answer") == "cached answer"
    assert llm.generate_text("same prompt", purpose="answer") == "cached answer"
    assert len(calls) == 1


def test_retries_transient_errors_then_succeeds(gemini, monkeypatch):
    attempts = {"n": 0}

    def flaky(prompt, purpose):
        attempts["n"] += 1
        if attempts["n"] < 3:
            raise _ApiError(503)
        return "ok"

    monkeypatch.setattr(llm, "_call_provider", flaky)
    assert llm.generate_text("p1", use_cache=False) == "ok"
    assert attempts["n"] == 3


def test_quota_errors_map_to_llm_quota_error(gemini, monkeypatch):
    def always_429(prompt, purpose):
        raise _ApiError(429)

    monkeypatch.setattr(llm, "_call_provider", always_429)
    with pytest.raises(llm.LLMQuotaError):
        llm.generate_text("p2", use_cache=False)


def test_non_retryable_error_fails_fast(gemini, monkeypatch):
    attempts = {"n": 0}

    def bad_request(prompt, purpose):
        attempts["n"] += 1
        raise _ApiError(400)

    monkeypatch.setattr(llm, "_call_provider", bad_request)
    with pytest.raises(llm.LLMUnavailableError):
        llm.generate_text("p3", use_cache=False)
    assert attempts["n"] == 1


def test_global_budget_applies_to_server_key_only(gemini, monkeypatch):
    monkeypatch.setenv("GLOBAL_DAILY_LLM_CALLS", "2")
    get_settings.cache_clear()
    monkeypatch.setattr(llm, "_call_provider", lambda p, purpose: "ok")
    llm.generate_text("a", use_cache=False)
    llm.generate_text("b", use_cache=False)
    with pytest.raises(llm.LLMQuotaError, match="shared daily Gemini budget"):
        llm.generate_text("c", use_cache=False)
    with llm.use_api_key("user-key-abcdefghijklmnop"):
        assert llm.generate_text("d", use_cache=False) == "ok"


def test_stream_text_streams_and_caches(gemini, monkeypatch):
    monkeypatch.setattr(llm, "_stream_provider", lambda p, purpose: iter(["Hel", "lo"]))
    assert list(llm.stream_text("stream prompt")) == ["Hel", "lo"]
    monkeypatch.setattr(llm, "_stream_provider", lambda p, purpose: (_ for _ in ()).throw(AssertionError("not cached")))
    assert list(llm.stream_text("stream prompt")) == ["Hello"]


def test_fake_provider_cites_context():
    out = llm._fake_response("[Segment 1 | Source: a.txt (Chunk 2)]\ntext", "answer")
    assert "[Source: a.txt (Chunk 2)]" in out
    assert llm._fake_response("Follow-up Question: what is it?\n", "rephrase") == "what is it?"


def test_comparison_keywords():
    assert llm.has_comparison_keywords("Python vs Rust")
    assert llm.has_comparison_keywords("what are the pros and cons")
    assert not llm.has_comparison_keywords("what is rust")


def test_query_routing_parses_names_and_all(monkeypatch):
    docs = ["all_hands.txt", "resume.pdf", "paper.docx"]
    monkeypatch.setattr(llm, "generate_text", lambda p, purpose="generic", use_cache=True: "ALL")
    assert llm.analyze_query_routing("summarise everything", docs) == []
    monkeypatch.setattr(
        llm, "generate_text", lambda p, purpose="generic", use_cache=True: '"resume.pdf", all_hands.txt, unknown.txt'
    )
    assert llm.analyze_query_routing("my resume and the all hands", docs) == ["resume.pdf", "all_hands.txt"]


def test_runaway_stream_is_cut_and_not_cached(gemini, monkeypatch):
    padding = ["| " + "-" * 40 + " "] * 200
    monkeypatch.setattr(llm, "_stream_provider", lambda p, purpose: iter(["| A | B |\n", *padding]))
    out = "".join(llm.stream_text("table prompt"))
    assert len(out) < 3000
    assert llm._cache_get(llm._cache_key("table prompt")) is None


def test_long_answers_are_capped(gemini, monkeypatch):
    monkeypatch.setenv("LLM_MAX_ANSWER_CHARS", "50")
    get_settings.cache_clear()
    monkeypatch.setattr(llm, "_call_provider", lambda p, purpose: "word " * 100)
    assert len(llm.generate_text("cap prompt", use_cache=False)) == 50
    assert not llm.looks_degenerate("normal prose " * 200)
