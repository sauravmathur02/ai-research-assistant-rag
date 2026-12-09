"""Request/response models for the public API."""

from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


def _not_blank(value: str, label: str) -> str:
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{label} cannot be empty.")
    return stripped


class GuestRequest(BaseModel):
    turnstile_token: str | None = None


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    display_name: str = Field(default="", max_length=80)
    turnstile_token: str | None = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=20, max_length=200)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"  # noqa: S105
    expires_in: int
    user: dict


class ChatTurn(BaseModel):
    question: str = Field(..., max_length=4000)
    answer: str = Field(..., max_length=20000)


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    chat_history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    force_comparison: bool = False
    use_multi_agent: bool = True
    enable_web_search: bool = False
    session_id: str | None = Field(default=None, max_length=32, pattern=r"^[a-zA-Z0-9_-]+$")

    @field_validator("question")
    @classmethod
    def _question(cls, value: str) -> str:
        return _not_blank(value, "Question")


class SessionCreateRequest(BaseModel):
    title: str = Field(default="New Research Session", max_length=120)


class SessionRenameRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)


class FeedbackRequest(BaseModel):
    value: Literal[-1, 0, 1]
    reason: str | None = Field(default=None, max_length=64)


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=500)
    mode: Literal["hybrid", "semantic", "keyword"] = "hybrid"
    source_filter: list[str] = Field(default_factory=list, max_length=50)
    top_k: int = Field(default=10, ge=1, le=50)
    min_similarity: int = Field(default=0, ge=0, le=100)
    include_web: bool = False

    @field_validator("query")
    @classmethod
    def _query(cls, value: str) -> str:
        return _not_blank(value, "Search query")


class SqlRequest(BaseModel):
    question: str | None = Field(default=None, max_length=1000)
    sql: str | None = Field(default=None, max_length=5000)
