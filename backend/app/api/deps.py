"""Shared FastAPI dependencies for session authentication."""

from __future__ import annotations

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import InterviewSession
from ..db.session import get_db
from ..security import verify_token


async def get_authenticated_session(
    session_id: str,
    x_session_token: str = Header(..., alias="X-Session-Token"),
    db: AsyncSession = Depends(get_db),
) -> InterviewSession:
    session = await db.get(InterviewSession, session_id)
    if not session or not verify_token(x_session_token, session.token_hash):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found or invalid session token.",
        )
    return session
