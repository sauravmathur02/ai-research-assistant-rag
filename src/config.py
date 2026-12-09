"""Centralised, validated application settings loaded from environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- Runtime ---------------------------------------------------------
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    log_json: bool = False
    app_version: str = "4.0.0"

    # --- Database --------------------------------------------------------
    database_url: str = "postgresql+psycopg://ara:ara@localhost:5433/ara"
    db_pool_size: int = 5
    db_max_overflow: int = 5

    # --- Auth ------------------------------------------------------------
    jwt_secret: str = "dev-only-change-me-dev-only-change-me"  # noqa: S105 - rejected in production
    jwt_issuer: str = "ai-research-assistant"
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    guest_ttl_hours: int = 72
    turnstile_secret: str = ""

    # --- CORS / HTTP -----------------------------------------------------
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000"
    cors_origin_regex: str = ""
    metrics_token: str = ""

    # --- LLM -------------------------------------------------------------
    llm_provider: Literal["gemini", "fake"] = "gemini"
    gemini_api_key: str = Field(default="", validation_alias="GEMINI_API_KEY")
    gemini_model: str = "gemini-2.5-flash-lite"
    llm_timeout_seconds: float = 30.0
    llm_max_output_tokens: int = 1536
    llm_max_answer_chars: int = 12000
    llm_cache_ttl_hours: int = 168
    fake_llm_latency_ms: int = 300
    allow_user_api_keys: bool = True

    # --- Retrieval -------------------------------------------------------
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    reranker_enabled: bool = False
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    torch_threads: int = 1  # per worker; avoids CPU oversubscription with several workers/threads

    # --- Quotas & limits -------------------------------------------------
    max_upload_mb: float = 5.0
    max_files_per_upload: int = 5
    guest_max_documents: int = 10
    user_max_documents: int = 50
    guest_max_dataset_mb: float = 5.0
    user_max_dataset_mb: float = 20.0
    guest_daily_queries: int = 25
    user_daily_queries: int = 100
    global_daily_llm_calls: int = 900
    requests_per_minute: int = 60
    auth_attempts_per_minute: int = 10
    guest_creations_per_ip_per_day: int = 20

    # --- Observability ---------------------------------------------------
    sentry_dsn: str = ""
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"

    @field_validator("database_url")
    @classmethod
    def _normalise_driver(cls, value: str) -> str:
        # Neon/Heroku style URLs use postgres:// or postgresql://; force the psycopg3 driver.
        if value.startswith("postgres://"):
            value = "postgresql://" + value[len("postgres://") :]
        if value.startswith("postgresql://"):
            value = "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return int(self.max_upload_mb * 1024 * 1024)

    def validate_for_production(self) -> None:
        """Fail fast on insecure configuration when running in production."""
        if self.environment != "production":
            return
        if self.jwt_secret.startswith("dev-only") or len(self.jwt_secret) < 32:
            raise RuntimeError("JWT_SECRET must be set to a random value of at least 32 characters in production.")


@lru_cache
def get_settings() -> Settings:
    return Settings()
