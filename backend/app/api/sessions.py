"""REST endpoints for session lifecycle, text-mode turns, and data deletion."""

from __future__ import annotations

import asyncio
import uuid
from typing import Optional

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db.models import InterviewSession, PlanRecord, SavedJD, SavedResume, TurnRecord, User, utcnow
from ..db.session import delete_checkpoints, get_db
from ..documents.parser import extract_resume_text, validate_jd_text
from ..security import create_session_limiter, generate_session_token, hash_token
from ..services.interview_service import (
    compute_elapsed_seconds,
    end_session,
    process_candidate_turn,
    run_preparation_task,
    start_or_resume_session,
)
from ..voice.pipeline import is_voice_runtime_available
from .deps import get_authenticated_session, get_current_user

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


class StartRequest(BaseModel):
    mode: Optional[str] = Field(default="text", pattern="^(voice|text)$")


class AnswerRequest(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class TabEventRequest(BaseModel):
    event_type: str = Field(default="tab_switch", pattern="^(tab_switch|window_blur|fullscreen_exit)$")
    duration_ms: Optional[int] = Field(default=None, ge=0, le=3600000)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_session(
    request: Request,
    background_tasks: BackgroundTasks,
    resume: Optional[UploadFile] = File(default=None),
    resume_id: Optional[str] = Form(default=None),
    save_resume: bool = Form(default=False),
    resume_label: Optional[str] = Form(default=None),
    jd: Optional[str] = Form(default=None),
    jd_id: Optional[str] = Form(default=None),
    save_jd: bool = Form(default=False),
    jd_title: Optional[str] = Form(default=None),
    jd_company: Optional[str] = Form(default=None),
    consent: bool = Form(...),
    current_user: Optional[User] = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    client_ip = request.client.host if request.client else "unknown"
    create_session_limiter.check(
        client_ip,
        max_hits=settings.create_rate_limit_max,
        window_seconds=settings.create_rate_limit_window_seconds,
    )

    if not consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consent to process your resume, JD, and audio/text is required.",
        )

    if not settings.llm_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="LLM is not configured yet. Add LLM_FAST_MODEL, LLM_STRONG_MODEL, and your provider API key to .env.",
        )

    # Resolve JD from saved library or pasted text
    cleaned_jd = ""
    if jd_id:
        saved_jd = await db.get(SavedJD, jd_id)
        if not saved_jd or (
            current_user and saved_jd.user_id is not None and saved_jd.user_id != current_user.id
        ):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved job description not found.")
        if not current_user and saved_jd.user_id is not None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to use saved job descriptions.")
        cleaned_jd = saved_jd.content_text
    elif jd:
        try:
            cleaned_jd = validate_jd_text(jd)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Paste a job description or pick a saved JD.",
        )

    active_count_res = await db.execute(
        select(func.count(InterviewSession.id)).where(
            InterviewSession.status.in_(["preparing", "active"])
        )
    )
    active_count = int(active_count_res.scalar_one() or 0)
    if active_count >= settings.max_concurrent_sessions:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="All interview slots are currently busy. Please try again in a few minutes.",
        )

    # Resolve resume from saved library or uploaded PDF/DOCX
    resume_text = ""
    uploaded_filename = ""
    if resume_id:
        saved_res = await db.get(SavedResume, resume_id)
        if not saved_res or (current_user and saved_res.user_id != current_user.id):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved resume not found.")
        if not current_user and saved_res.user_id is not None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to use saved resumes.")
        resume_text = saved_res.content_text
    elif resume is not None and (resume.filename or ""):
        data = await resume.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Resume file must be under 5 MB.",
            )
        uploaded_filename = resume.filename or "resume.pdf"
        try:
            resume_text = await asyncio.to_thread(extract_resume_text, uploaded_filename, data)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Upload a resume or pick a saved resume.",
        )

    # Optionally save newly uploaded resume / pasted JD into the reusable library
    if (save_resume and not resume_id and resume_text) or (save_jd and not jd_id and cleaned_jd):
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Please sign in to save resumes and job descriptions to your account.",
            )
    if save_resume and not resume_id and resume_text and current_user:
        clean_label = (resume_label or "").strip() or uploaded_filename.rsplit(".", 1)[0][:160]
        db.add(
            SavedResume(
                id=str(uuid.uuid4()),
                user_id=current_user.id,
                label=clean_label[:160],
                filename=uploaded_filename[:255],
                content_text=resume_text,
                char_count=len(resume_text),
                created_at=utcnow(),
            )
        )

    if save_jd and not jd_id and cleaned_jd and current_user:
        first_line = next((ln.strip() for ln in cleaned_jd.splitlines() if ln.strip()), "Saved JD")
        clean_title = (jd_title or "").strip() or first_line[:80]
        db.add(
            SavedJD(
                id=str(uuid.uuid4()),
                user_id=current_user.id,
                title=clean_title[:160],
                company=(jd_company or "").strip()[:120] or None,
                content_text=cleaned_jd,
                char_count=len(cleaned_jd),
                created_at=utcnow(),
            )
        )

    session_id = str(uuid.uuid4())
    token = generate_session_token()
    session = InterviewSession(
        id=session_id,
        user_id=current_user.id if current_user else None,
        token_hash=hash_token(token),
        status="preparing",
        mode="voice" if (settings.voice_configured and is_voice_runtime_available()) else "text",
        phase="intro",
        resume_text=resume_text,
        jd_text=cleaned_jd,
        consent_at=utcnow(),
    )
    db.add(session)
    await db.commit()

    background_tasks.add_task(run_preparation_task, session_id)
    return {
        "session_id": session_id,
        "token": token,
        "status": "preparing",
    }


@router.get("/{session_id}")
async def get_session_status(
    session: InterviewSession = Depends(get_authenticated_session),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    plan_rec = await db.get(PlanRecord, session.id)
    plan_data = plan_rec.json if plan_rec else None
    turns_count_res = await db.execute(
        select(func.count(TurnRecord.id)).where(TurnRecord.session_id == session.id)
    )
    turns_count = int(turns_count_res.scalar_one() or 0)
    elapsed = compute_elapsed_seconds(session)

    summary = None
    if plan_data:
        job = plan_data.get("job") or {}
        skill_match = plan_data.get("skill_match") or {}
        plan_qs = plan_data.get("plan") or []
        summary = {
            "job_title": job.get("title", "Software Engineer"),
            "seniority": job.get("seniority", ""),
            "question_count": len(plan_qs),
            "phases": list(dict.fromkeys(q.get("phase") for q in plan_qs)),
            "overlap_ratio": skill_match.get("overlap_ratio"),
            "matched_skills": skill_match.get("matched_skills", [])[:8],
            "missing_must_have": skill_match.get("missing_must_have", [])[:6],
        }

    return {
        "session_id": session.id,
        "status": session.status,
        "mode": session.mode,
        "phase": session.phase,
        "error_message": session.error_message,
        "ended_reason": session.ended_reason,
        "elapsed_seconds": elapsed,
        "time_remaining": max(0, settings.interview_target_minutes * 60 - elapsed),
        "target_seconds": settings.interview_target_minutes * 60,
        "max_seconds": settings.interview_max_minutes * 60,
        "has_turns": turns_count > 0,
        "voice_available": settings.voice_configured and is_voice_runtime_available(),
        "summary": summary,
    }


@router.post("/{session_id}/start")
async def start_session(
    body: StartRequest | None = None,
    session: InterviewSession = Depends(get_authenticated_session),
):
    try:
        return await start_or_resume_session(session.id, mode=body.mode if body else None)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


@router.post("/{session_id}/answer")
async def submit_answer(
    body: AnswerRequest,
    session: InterviewSession = Depends(get_authenticated_session),
):
    if session.status in ("preparing", "failed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Interview is not ready yet.",
        )
    try:
        return await process_candidate_turn(session.id, body.text)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Turn processing failed ({type(exc).__name__}). Please try again.",
        )


@router.post("/{session_id}/events")
async def record_session_event(
    body: TabEventRequest,
    session: InterviewSession = Depends(get_authenticated_session),
    db: AsyncSession = Depends(get_db),
):
    elapsed = compute_elapsed_seconds(session)
    existing = list(session.tab_switches or [])
    entry = {
        "seq": len(existing) + 1,
        "event_type": body.event_type,
        "phase": session.phase,
        "elapsed_seconds": elapsed,
        "duration_ms": body.duration_ms,
        "timestamp": utcnow().isoformat(),
    }
    session.tab_switches = [*existing, entry]
    await db.commit()
    return {
        "recorded": True,
        "count": len(session.tab_switches),
        "event": entry,
    }


@router.post("/{session_id}/end")
async def end_interview(session: InterviewSession = Depends(get_authenticated_session)):
    try:
        return await end_session(session.id, reason="candidate_ended")
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.delete("/{session_id}", status_code=status.HTTP_200_OK)
async def delete_session(
    session: InterviewSession = Depends(get_authenticated_session),
    db: AsyncSession = Depends(get_db),
):
    session_id = session.id
    await db.delete(session)
    await db.commit()
    await delete_checkpoints(session_id)
    return {"deleted": True, "session_id": session_id}
