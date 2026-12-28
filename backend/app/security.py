"""Session tokens, signed WebRTC tickets, and lightweight rate limiting."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict, deque
from typing import Optional

from fastapi import HTTPException, status

from .config import get_settings


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    secret = get_settings().app_secret.encode("utf-8")
    return hmac.new(secret, token.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_token(token: str, token_hash: str) -> bool:
    computed = hash_token(token)
    return secrets.compare_digest(computed.encode("utf-8"), token_hash.encode("utf-8"))


def create_rtc_ticket(session_id: str, ttl_seconds: Optional[int] = None) -> tuple[str, int]:
    """Create a short-lived HMAC-signed ticket bound to a session ID."""
    settings = get_settings()
    ttl = ttl_seconds or settings.rtc_ticket_ttl_seconds
    expires_at = int(time.time()) + ttl
    payload = {
        "sid": session_id,
        "exp": expires_at,
        "nonce": secrets.token_urlsafe(8),
    }
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii")
    sig = hmac.new(
        settings.app_secret.encode("utf-8"),
        raw.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{raw}.{sig}", expires_at


def verify_rtc_ticket(ticket: str) -> str:
    """Validate signature & expiry; return session_id or raise 401."""
    settings = get_settings()
    if "." not in ticket:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid RTC ticket")
    raw, sig = ticket.split(".", 1)
    expected = hmac.new(
        settings.app_secret.encode("utf-8"),
        raw.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not secrets.compare_digest(sig.encode("ascii"), expected.encode("ascii")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid RTC ticket signature")
    try:
        payload = json.loads(base64.urlsafe_b64decode(raw.encode("ascii")).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed RTC ticket")
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="RTC ticket expired")
    sid = payload.get("sid")
    if not sid or not isinstance(sid, str):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing session ID in ticket")
    return sid


class SlidingWindowRateLimiter:
    """Simple per-key in-memory rate limiter for session creation."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_hits: int, window_seconds: int) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_hits:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many interview sessions created recently. Please wait and try again.",
            )
        bucket.append(now)


create_session_limiter = SlidingWindowRateLimiter()
