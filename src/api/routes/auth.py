from fastapi import APIRouter, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool

from src import auth
from src.api.deps import CurrentUser, client_ip
from src.api.schemas import GuestRequest, LoginRequest, RefreshRequest, RegisterRequest, TokenResponse
from src.config import get_settings
from src.models import User
from src.quotas import DAY, MINUTE, current, hit, hit_sliding
from src.workspace import seed_workspace_from_template

router = APIRouter(prefix="/api/auth", tags=["auth"])
_optional_bearer = HTTPBearer(auto_error=False)


def _user_payload(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "display_name": user.display_name,
        "is_guest": user.is_guest,
        "expires_at": user.expires_at.isoformat() if user.expires_at else None,
    }


def _tokens(user: User) -> TokenResponse:
    pair = auth.issue_tokens(user)
    return TokenResponse(
        access_token=pair.access_token,
        refresh_token=pair.refresh_token,
        expires_in=pair.expires_in,
        user=_user_payload(user),
    )


def _throttle(request: Request, bucket: str) -> None:
    hit_sliding(
        f"{bucket}:{client_ip(request)}",
        MINUTE,
        get_settings().auth_attempts_per_minute,
        kind=bucket,
        message="Too many attempts. Please wait a minute.",
    )


@router.post("/guest", response_model=TokenResponse)
def create_guest(body: GuestRequest, request: Request) -> TokenResponse:
    """Create an anonymous, auto-expiring workspace pre-loaded with demo documents."""
    _throttle(request, "auth")
    ip = client_ip(request)
    auth.verify_turnstile(body.turnstile_token, ip)
    hit(
        f"guest:{ip}",
        DAY,
        get_settings().guest_creations_per_ip_per_day,
        kind="guest_create",
        message="Guest limit reached for today.",
    )
    user = auth.create_guest()
    seed_workspace_from_template(user.id)
    return _tokens(user)


@router.post("/register", response_model=TokenResponse)
def register(
    body: RegisterRequest,
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(_optional_bearer),
) -> TokenResponse:
    """Create an account. When called with a guest's token, the guest workspace is kept."""
    _throttle(request, "auth")
    auth.verify_turnstile(body.turnstile_token, client_ip(request))
    guest_id = None
    if creds is not None:
        try:
            principal = auth.decode_access_token(creds.credentials)
            guest_id = principal.user_id if principal.is_guest else None
        except auth.AuthError:
            guest_id = None
    user = auth.register_user(body.email, body.password, body.display_name, upgrade_guest_id=guest_id)
    if guest_id is None:
        seed_workspace_from_template(user.id)
    return _tokens(user)


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request) -> TokenResponse:
    _throttle(request, "login")
    return _tokens(auth.authenticate(body.email, body.password))


@router.post("/refresh")
def refresh(body: RefreshRequest, request: Request) -> dict:
    _throttle(request, "refresh")
    pair = auth.rotate_refresh_token(body.refresh_token)
    return {
        "access_token": pair.access_token,
        "refresh_token": pair.refresh_token,
        "token_type": "bearer",
        "expires_in": pair.expires_in,
    }


@router.post("/logout")
def logout(body: RefreshRequest) -> dict:
    auth.revoke_refresh_token(body.refresh_token)
    return {"ok": True}


@router.get("/me")
async def me(principal: CurrentUser) -> dict:
    user = await run_in_threadpool(auth.load_user, principal.user_id)
    settings = get_settings()
    limit = settings.guest_daily_queries if principal.is_guest else settings.user_daily_queries
    used = await run_in_threadpool(current, f"q:{principal.user_id}", DAY)
    return {
        "user": _user_payload(user) if user else None,
        "quota": {"daily_queries_limit": limit, "daily_queries_used": used},
        "features": {"byo_api_key": settings.allow_user_api_keys, "turnstile": bool(settings.turnstile_secret)},
    }


@router.delete("/me")
def delete_account(principal: CurrentUser) -> dict:
    """Permanently delete the account and every row it owns (cascading foreign keys)."""
    auth.delete_user(principal.user_id)
    return {"ok": True}
