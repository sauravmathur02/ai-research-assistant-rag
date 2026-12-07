"""Authentication: argon2 password hashing, short-lived JWT access tokens, rotating refresh tokens.

Refresh tokens are opaque random strings stored only as SHA-256 hashes. Each refresh rotates the
token; presenting an already-rotated token revokes the whole token family (theft detection).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import logging
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
import httpx
import jwt
from sqlalchemy import select, update

from src.config import get_settings
from src.db import session_scope
from src.models import RefreshToken, User, new_id, utc_now

logger = logging.getLogger("ara.auth")
_hasher = PasswordHasher()
_DUMMY_HASH = _hasher.hash("timing-equaliser-not-a-real-password")


class AuthError(Exception):
    def __init__(self, message: str, status_code: int = 401):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class Principal:
    user_id: str
    is_guest: bool


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str
    expires_in: int


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def create_access_token(user_id: str, is_guest: bool) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "guest": is_guest,
        "type": "access",
        "iss": settings.jwt_issuer,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "jti": secrets.token_hex(8),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> Principal:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "sub", "iss"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthError("Access token expired.") from exc
    except jwt.PyJWTError as exc:
        raise AuthError("Invalid access token.") from exc
    if payload.get("type") != "access":
        raise AuthError("Invalid token type.")
    return Principal(user_id=str(payload["sub"]), is_guest=bool(payload.get("guest")))


def _issue_refresh(s, user_id: str, family_id: str | None = None) -> str:
    raw = secrets.token_urlsafe(48)
    s.add(
        RefreshToken(
            user_id=user_id,
            token_hash=_sha256(raw),
            family_id=family_id or new_id(),
            expires_at=utc_now() + timedelta(days=get_settings().refresh_token_days),
        )
    )
    return raw


def issue_tokens(user: User) -> TokenPair:
    with session_scope() as s:
        refresh = _issue_refresh(s, user.id)
    return TokenPair(
        access_token=create_access_token(user.id, user.is_guest),
        refresh_token=refresh,
        expires_in=get_settings().access_token_minutes * 60,
    )


def rotate_refresh_token(raw_token: str) -> TokenPair:
    now = utc_now()
    with session_scope() as s:
        token = s.scalar(select(RefreshToken).where(RefreshToken.token_hash == _sha256(raw_token)).with_for_update())
        if token is None:
            raise AuthError("Invalid refresh token.")
        if token.revoked_at is not None:
            # Reuse of a rotated token: assume theft and revoke the entire family.
            s.execute(
                update(RefreshToken)
                .where(RefreshToken.family_id == token.family_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            logger.warning("Refresh token reuse detected; family %s revoked", token.family_id)
            s.commit()
            raise AuthError("Refresh token reuse detected. Please sign in again.")
        if token.expires_at < now:
            raise AuthError("Refresh token expired. Please sign in again.")
        user = s.get(User, token.user_id)
        if user is None or (user.expires_at is not None and user.expires_at < now):
            raise AuthError("Account no longer exists.")
        token.revoked_at = now
        new_refresh = _issue_refresh(s, user.id, family_id=token.family_id)
        is_guest = user.is_guest
        user_id = user.id
    return TokenPair(
        access_token=create_access_token(user_id, is_guest),
        refresh_token=new_refresh,
        expires_in=get_settings().access_token_minutes * 60,
    )


def revoke_refresh_token(raw_token: str) -> None:
    with session_scope() as s:
        token = s.scalar(select(RefreshToken).where(RefreshToken.token_hash == _sha256(raw_token)))
        if token is not None:
            s.execute(
                update(RefreshToken)
                .where(RefreshToken.family_id == token.family_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=utc_now())
            )


def create_guest() -> User:
    with session_scope() as s:
        user = User(
            display_name="Guest",
            is_guest=True,
            expires_at=utc_now() + timedelta(hours=get_settings().guest_ttl_hours),
        )
        s.add(user)
        s.flush()
        return user


def register_user(email: str, password: str, display_name: str, upgrade_guest_id: str | None = None) -> User:
    """Create an account; if called by a guest, convert that guest in place so their work is kept."""
    email = email.strip().lower()
    with session_scope() as s:
        if s.scalar(select(User.id).where(User.email == email)):
            raise AuthError("An account with this email already exists.", status_code=409)
        user = s.get(User, upgrade_guest_id) if upgrade_guest_id else None
        if user is None or not user.is_guest:
            user = User()
            s.add(user)
        user.email = email
        user.password_hash = hash_password(password)
        user.display_name = display_name.strip()[:80] or email.split("@")[0]
        user.is_guest = False
        user.expires_at = None
        s.flush()
        return user


def authenticate(email: str, password: str) -> User:
    with session_scope() as s:
        user = s.scalar(select(User).where(User.email == email.strip().lower()))
        if not verify_password(user.password_hash if user else None, password) or user is None:
            raise AuthError("Invalid email or password.")
        if _hasher.check_needs_rehash(user.password_hash or ""):
            user.password_hash = hash_password(password)
        user.last_seen_at = utc_now()
        return user


def load_user(user_id: str) -> User | None:
    with session_scope() as s:
        user = s.get(User, user_id)
        if user is None:
            return None
        now = utc_now()
        if user.expires_at is not None and user.expires_at < now:
            return None
        if (now - user.last_seen_at).total_seconds() > 300:
            user.last_seen_at = now
        return user


def delete_user(user_id: str) -> None:
    with session_scope() as s:
        user = s.get(User, user_id)
        if user is not None:
            s.delete(user)


def verify_turnstile(token: str | None, remote_ip: str | None) -> None:
    """Validate a Cloudflare Turnstile token (skipped when TURNSTILE_SECRET is unset)."""
    secret = get_settings().turnstile_secret
    if not secret:
        return
    if not token:
        raise AuthError("Bot check required.", status_code=400)
    try:
        resp = httpx.post(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data={"secret": secret, "response": token, **({"remoteip": remote_ip} if remote_ip else {})},
            timeout=5.0,
        )
        ok = bool(resp.json().get("success"))
    except Exception as exc:
        logger.warning("Turnstile verification failed: %s", exc)
        ok = False
    if not ok:
        raise AuthError("Bot check failed. Please retry.", status_code=400)
