"""Report retrieval endpoint (202 while generating, 200 when ready)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import InterviewSession, ReportRecord
from ..db.session import get_db
from ..services.interview_service import schedule_report_generation
from .deps import get_authenticated_session

router = APIRouter(prefix="/api/sessions", tags=["reports"])


@router.get("/{session_id}/report")
async def get_report(
    session: InterviewSession = Depends(get_authenticated_session),
    db: AsyncSession = Depends(get_db),
):
    if session.status not in ("completed", "abandoned"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="End the interview before requesting the feedback report.",
        )

    report_rec = await db.get(ReportRecord, session.id)
    if not report_rec:
        schedule_report_generation(session.id)
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content={"status": "generating", "session_id": session.id},
        )

    payload = dict(report_rec.json or {})
    if "tab_switches" not in payload:
        switches = list(session.tab_switches or [])
        payload["tab_switches"] = switches
        payload["tab_switch_count"] = len(switches)
    return payload
