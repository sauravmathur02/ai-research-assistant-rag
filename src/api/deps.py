"""FastAPI dependencies: authentication, per-user rate limiting, client metadata."""

from typing import Annotated

from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool

from src.auth import AuthError, Principal, decode_access_token, load_user
from src.config import get_settings
from src.observability import user_id_var
from src.quotas import MINUTE, hit

_bearer = HTTPBearer(auto_error=False)


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


async def get_principal(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Principal:
    if creds is None or creds.scheme.lower() != "bearer":
        raise AuthError("Not authenticated.")
    principal = decode_access_token(creds.credentials)
    user = await run_in_threadpool(load_user, principal.user_id)
    if user is None:
        raise AuthError("Account no longer exists.")
    user_id_var.set(principal.user_id)
    return principal


async def rate_limited_principal(principal: Annotated[Principal, Depends(get_principal)]) -> Principal:
    """Authenticated principal, additionally limited to N requests/minute (shared across instances)."""
    await run_in_threadpool(
        hit,
        f"rpm:{principal.user_id}",
        MINUTE,
        get_settings().requests_per_minute,
        "rpm",
        1,
        "Too many requests. Please slow down.",
    )
    return principal


def user_api_key(x_gemini_api_key: Annotated[str | None, Header()] = None) -> str | None:
    """Optional bring-your-own Gemini key, sent per request and never stored server-side."""
    if not get_settings().allow_user_api_keys:
        return None
    key = (x_gemini_api_key or "").strip()
    return key if 20 <= len(key) <= 200 else None


CurrentUser = Annotated[Principal, Depends(rate_limited_principal)]
UserApiKey = Annotated[str | None, Depends(user_api_key)]
