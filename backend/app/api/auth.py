"""Authentication endpoints: email/password registration, login, and Google Sign-In."""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.parse
import urllib.request
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db.models import User, utcnow
from ..db.session import get_db
from ..security import create_auth_token, hash_password, verify_password
from .deps import require_current_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class GoogleAuthRequest(BaseModel):
    credential: str = Field(min_length=10)


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "auth_provider": user.auth_provider,
        "avatar_url": user.avatar_url,
        "created_at": user.created_at.isoformat(),
    }


def _auth_response(user: User) -> dict:
    token, expires_at = create_auth_token(user.id)
    return {
        "token": token,
        "expires_at": expires_at,
        "user": _serialize_user(user),
    }


def _verify_google_id_token(id_token: str) -> dict:
    """Verify a Google Identity Services ID token via Google's tokeninfo endpoint."""
    url = f"https://oauth2.googleapis.com/tokeninfo?id_token={urllib.parse.quote(id_token)}"
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Google sign-in token.",
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to verify Google sign-in token right now.",
        )

    settings = get_settings()
    if settings.google_client_id and data.get("aud") != settings.google_client_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token audience does not match this application.",
        )
    if str(data.get("email_verified", "")).lower() != "true":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email is not verified.",
        )
    if not data.get("sub") or not data.get("email"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token is missing required user information.",
        )
    return data


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Enter a valid email address.")

    existing = await db.execute(select(User).where(User.email == email))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in.",
        )

    user = User(
        id=str(uuid.uuid4()),
        email=email,
        full_name=body.full_name.strip()[:160],
        password_hash=hash_password(body.password),
        auth_provider="local",
        created_at=utcnow(),
    )
    db.add(user)
    await db.commit()
    return _auth_response(user)


@router.post("/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    res = await db.execute(select(User).where(User.email == email))
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.password_hash:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account uses Google Sign-In. Please continue with Google.",
        )
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    return _auth_response(user)


@router.post("/google")
async def google_login(body: GoogleAuthRequest, db: AsyncSession = Depends(get_db)):
    token_data = await asyncio.to_thread(_verify_google_id_token, body.credential)
    google_sub = str(token_data["sub"])
    email = str(token_data["email"]).strip().lower()
    full_name = str(token_data.get("name") or email.split("@")[0]).strip()[:160]
    avatar_url = str(token_data.get("picture") or "").strip()[:512] or None

    res = await db.execute(select(User).where((User.google_sub == google_sub) | (User.email == email)))
    user = res.scalar_one_or_none()
    if user:
        if not user.google_sub:
            user.google_sub = google_sub
        if avatar_url and not user.avatar_url:
            user.avatar_url = avatar_url
        await db.commit()
    else:
        user = User(
            id=str(uuid.uuid4()),
            email=email,
            full_name=full_name,
            password_hash=None,
            auth_provider="google",
            google_sub=google_sub,
            avatar_url=avatar_url,
            created_at=utcnow(),
        )
        db.add(user)
        await db.commit()

    return _auth_response(user)


@router.get("/me")
async def get_me(current_user: User = Depends(require_current_user)):
    return {"user": _serialize_user(current_user)}
