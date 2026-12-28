"""WebRTC signaling endpoints using short-lived signed tickets and SmallWebRTCRequestHandler."""

from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db.models import InterviewSession
from ..db.session import get_db, get_session_factory
from ..security import create_rtc_ticket, verify_rtc_ticket
from ..services.interview_service import pause_session_clock
from ..voice.pipeline import is_voice_runtime_available, run_voice_pipeline
from .deps import get_authenticated_session

logger = logging.getLogger(__name__)
router = APIRouter(tags=["rtc"])

_webrtc_handler: Any = None
_active_sessions: set[str] = set()


def _get_webrtc_handler():
    global _webrtc_handler
    if _webrtc_handler is not None:
        return _webrtc_handler
    from pipecat.transports.smallwebrtc.connection import IceServer
    from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequestHandler

    settings = get_settings()
    ice_servers = [
        IceServer(
            urls=srv["urls"],
            username=srv.get("username"),
            credential=srv.get("credential"),
        )
        for srv in settings.ice_server_list
    ]
    _webrtc_handler = SmallWebRTCRequestHandler(ice_servers=ice_servers)
    return _webrtc_handler


async def close_webrtc_handler() -> None:
    global _webrtc_handler
    if _webrtc_handler is not None:
        try:
            await _webrtc_handler.close()
        except Exception:
            pass
        _webrtc_handler = None


@router.post("/api/sessions/{session_id}/rtc-ticket")
async def issue_rtc_ticket(
    session: InterviewSession = Depends(get_authenticated_session),
):
    settings = get_settings()
    if not is_voice_runtime_available() or not settings.voice_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Voice mode is not configured (set DEEPGRAM_API_KEY and install pipecat-ai[webrtc,deepgram,silero]). Use typed mode instead.",
        )
    if session.status in ("preparing", "failed", "completed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot start voice connection while session is {session.status}.",
        )
    if session.id in _active_sessions:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This interview session is already active in another tab or window.",
        )

    ticket, expires_at = create_rtc_ticket(session.id)
    return {
        "ticket": ticket,
        "expires_at": expires_at,
        "offer_url": f"/api/rtc/{ticket}/offer",
        "ice_servers": settings.ice_server_list,
    }


async def _run_tracked_voice_pipeline(session_id: str, webrtc_connection: Any) -> None:
    _active_sessions.add(session_id)
    try:
        await run_voice_pipeline(session_id, webrtc_connection)
    except Exception:
        logger.exception("Voice pipeline failed for session %s", session_id)
    finally:
        _active_sessions.discard(session_id)
        # Pause clock if session wasn't completed yet (supports reconnect grace window)
        factory = get_session_factory()
        async with factory() as db:
            session = await db.get(InterviewSession, session_id)
            if session and session.status == "active":
                pause_session_clock(session)
                await db.commit()


@router.post("/api/rtc/{ticket}/offer")
async def rtc_offer(
    ticket: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    session_id = verify_rtc_ticket(ticket)
    if not is_voice_runtime_available() or not get_settings().voice_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Voice mode is unavailable on this server.",
        )
    session = await db.get(InterviewSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    if session_id in _active_sessions:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another tab is already connected to this session.",
        )

    from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequest

    body = await request.json()
    webrtc_request = SmallWebRTCRequest(**body)
    handler = _get_webrtc_handler()

    async def on_connection(connection: Any):
        background_tasks.add_task(_run_tracked_voice_pipeline, session_id, connection)

    return await handler.handle_web_request(
        request=webrtc_request,
        webrtc_connection_callback=on_connection,
    )


@router.patch("/api/rtc/{ticket}/offer")
async def rtc_ice_patch(ticket: str, request: Request):
    verify_rtc_ticket(ticket)
    if not is_voice_runtime_available():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Voice mode unavailable.")

    from pipecat.transports.smallwebrtc.request_handler import (
        IceCandidate,
        SmallWebRTCPatchRequest,
    )

    body = await request.json()
    raw_candidates = body.get("candidates") or []
    candidates = [
        IceCandidate(**c) if isinstance(c, dict) else c
        for c in raw_candidates
    ]
    handler = _get_webrtc_handler()
    await handler.handle_patch_request(
        SmallWebRTCPatchRequest(pc_id=body["pc_id"], candidates=candidates)
    )
    return {"status": "ok"}
