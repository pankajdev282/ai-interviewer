"""Shared orchestration for preparation, turns, server clock, and report generation."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import func, select

from ..config import get_settings
from ..db.models import (
    EvaluationRecord,
    InterviewSession,
    PlanRecord,
    ReportRecord,
    TurnRecord,
    utcnow,
)
from ..db.session import get_session_factory
from ..graph.build import graphs
from ..graph.rules import CLOSING_TEXT

logger = logging.getLogger(__name__)

# Per-session asyncio locks to serialize concurrent turns (voice + typed fallback)
_session_locks: dict[str, asyncio.Lock] = {}
_report_tasks: dict[str, asyncio.Task[None]] = {}


def get_session_lock(session_id: str) -> asyncio.Lock:
    lock = _session_locks.get(session_id)
    if lock is None:
        lock = asyncio.Lock()
        _session_locks[session_id] = lock
    return lock


def compute_elapsed_seconds(session: InterviewSession) -> int:
    """Server-authoritative clock: adds active elapsed time since started_at."""
    base = session.elapsed_seconds or 0
    if session.status == "active" and session.started_at is not None:
        started = session.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        delta = int((utcnow() - started).total_seconds())
        return max(0, base + max(0, delta))
    return max(0, base)


def pause_session_clock(session: InterviewSession) -> None:
    if session.status == "active" and session.started_at is not None:
        session.elapsed_seconds = compute_elapsed_seconds(session)
        session.started_at = None
        session.paused_at = utcnow()
        session.status = "paused"


def resume_session_clock(session: InterviewSession) -> None:
    if session.status in ("ready", "paused"):
        session.started_at = utcnow()
        session.paused_at = None
        session.status = "active"


async def append_turn(
    db,
    session_id: str,
    role: str,
    text: str,
    phase: str,
    question_id: Optional[str] = None,
    stt_confidence: Optional[float] = None,
) -> int:
    result = await db.execute(
        select(func.coalesce(func.max(TurnRecord.seq), 0)).where(TurnRecord.session_id == session_id)
    )
    next_seq = int(result.scalar_one() or 0) + 1
    db.add(
        TurnRecord(
            session_id=session_id,
            seq=next_seq,
            role=role,
            text=text,
            phase=phase,
            question_id=question_id,
            stt_confidence=stt_confidence,
        )
    )
    return next_seq


async def run_preparation_task(session_id: str) -> None:
    """Background task: runs Preparation graph and saves plan to PostgreSQL."""
    factory = get_session_factory()
    async with factory() as db:
        session = await db.get(InterviewSession, session_id)
        if not session:
            return
        try:
            assert graphs.prep_graph is not None
            result = await graphs.prep_graph.ainvoke(
                {
                    "session_id": session_id,
                    "resume_text": session.resume_text,
                    "jd_text": session.jd_text,
                    "attempts": 0,
                }
            )
            plan_payload = {
                "profile": result.get("profile") or {},
                "job": result.get("job") or {},
                "skill_match": result.get("skill_match") or {},
                "plan": result.get("plan") or [],
                "opening": result.get("opening")
                or "Hello, and welcome. Could you tell me a bit about yourself?",
                "valid": result.get("valid", True),
                "validation_errors": result.get("validation_errors") or [],
            }
            existing = await db.get(PlanRecord, session_id)
            if existing:
                existing.json = plan_payload
            else:
                db.add(PlanRecord(session_id=session_id, json=plan_payload))
            session.status = "ready"
            session.error_message = None
            await db.commit()
            logger.info("Preparation complete for session %s (%d questions)", session_id, len(plan_payload["plan"]))
        except Exception as exc:
            logger.exception("Preparation failed for session %s", session_id)
            session.status = "failed"
            session.error_message = f"{type(exc).__name__}: {exc}"
            await db.commit()


async def start_or_resume_session(session_id: str, mode: Optional[str] = None) -> dict[str, Any]:
    """Start a ready session or resume a paused/active session, returning opening or resume prompt."""
    factory = get_session_factory()
    async with get_session_lock(session_id):
        async with factory() as db:
            session = await db.get(InterviewSession, session_id)
            if not session:
                raise ValueError("Session not found")
            if session.status == "preparing":
                raise RuntimeError("Session is still preparing")
            if session.status == "failed":
                raise RuntimeError(session.error_message or "Preparation failed")

            plan_rec = await db.get(PlanRecord, session_id)
            if not plan_rec:
                raise RuntimeError("Interview plan missing")
            plan_data = plan_rec.json
            plan_qs = plan_data.get("plan") or []

            if mode in ("voice", "text"):
                session.mode = mode

            turns_res = await db.execute(
                select(TurnRecord)
                .where(TurnRecord.session_id == session_id)
                .order_by(TurnRecord.seq)
            )
            existing_turns = list(turns_res.scalars().all())
            is_resume = len(existing_turns) > 0

            if session.status != "completed":
                resume_session_clock(session)

            if not is_resume:
                first_q = plan_qs[0] if plan_qs else {}
                opening = plan_data.get("opening") or "Hello, and welcome. Tell me about yourself."
                session.phase = first_q.get("phase", "intro")
                await append_turn(
                    db,
                    session_id,
                    role="interviewer",
                    text=opening,
                    phase=session.phase,
                    question_id=first_q.get("id"),
                )
                # Seed the LangGraph checkpoint state for this session
                assert graphs.turn_graph is not None
                await graphs.turn_graph.aupdate_state(
                    {"configurable": {"thread_id": session_id}},
                    {
                        "session_id": session_id,
                        "jd_text": session.jd_text,
                        "profile": plan_data.get("profile") or {},
                        "job": plan_data.get("job") or {},
                        "plan": plan_qs,
                        "phase": session.phase,
                        "current_question_id": first_q.get("id"),
                        "current_question_text": first_q.get("question", opening),
                        "question_index": 0,
                        "follow_up_count": 0,
                        "difficulty": first_q.get("difficulty", 2),
                        "elapsed_seconds": 0,
                        "off_topic_count": 0,
                        "abuse_warnings": 0,
                        "silence_count": 0,
                        "done": False,
                        "reply": opening,
                        "messages": [{"role": "interviewer", "content": opening}],
                        "evaluations": [],
                    },
                )
                reply = opening
            else:
                last_interviewer = next(
                    (t.text for t in reversed(existing_turns) if t.role == "interviewer"),
                    plan_data.get("opening", ""),
                )
                reply = (
                    f"Welcome back. Let's continue where we left off. {last_interviewer}"
                    if session.status != "completed"
                    else last_interviewer
                )

            elapsed = compute_elapsed_seconds(session)
            settings = get_settings()
            await db.commit()
            return {
                "reply": reply,
                "resumed": is_resume,
                "phase": session.phase,
                "status": session.status,
                "elapsed_seconds": elapsed,
                "time_remaining": max(0, settings.interview_target_minutes * 60 - elapsed),
                "target_seconds": settings.interview_target_minutes * 60,
                "max_seconds": settings.interview_max_minutes * 60,
                "turns": [
                    {
                        "seq": t.seq,
                        "role": t.role,
                        "text": t.text,
                        "phase": t.phase,
                        "created_at": t.created_at.isoformat(),
                    }
                    for t in existing_turns
                ]
                + (
                    []
                    if is_resume
                    else [
                        {
                            "seq": 1,
                            "role": "interviewer",
                            "text": reply,
                            "phase": session.phase,
                            "created_at": utcnow().isoformat(),
                        }
                    ]
                ),
            }


async def process_candidate_turn(
    session_id: str,
    text: str,
    stt_confidence: Optional[float] = None,
) -> dict[str, Any]:
    """Run one turn through LangGraph, persist turns & evaluations, and manage clock/end state."""
    settings = get_settings()
    factory = get_session_factory()

    async with get_session_lock(session_id):
        async with factory() as db:
            session = await db.get(InterviewSession, session_id)
            if not session:
                raise ValueError("Session not found")
            if session.status in ("completed", "abandoned"):
                return {
                    "reply": CLOSING_TEXT,
                    "phase": "closing",
                    "done": True,
                    "elapsed_seconds": session.elapsed_seconds,
                    "time_remaining": 0,
                    "notice": None,
                }
            if session.status in ("ready", "paused"):
                resume_session_clock(session)

            elapsed = compute_elapsed_seconds(session)
            plan_rec = await db.get(PlanRecord, session_id)
            plan_data = plan_rec.json if plan_rec else {}
            plan_qs = plan_data.get("plan") or []

            # Fetch current checkpoint state to know current question id and evaluation count
            assert graphs.turn_graph is not None
            config = {"configurable": {"thread_id": session_id}}
            snap = await graphs.turn_graph.aget_state(config)
            prev_values = snap.values if snap and snap.values else {}
            prev_eval_count = len(prev_values.get("evaluations") or [])
            prev_q_id = prev_values.get("current_question_id")

            # If checkpoint was lost (e.g., server restart with InMemorySaver), rebuild minimal state
            turn_input: dict[str, Any] = {
                "last_answer": text,
                "elapsed_seconds": elapsed,
            }
            if not prev_values.get("plan"):
                turn_input.update(
                    {
                        "session_id": session_id,
                        "jd_text": session.jd_text,
                        "profile": plan_data.get("profile") or {},
                        "job": plan_data.get("job") or {},
                        "plan": plan_qs,
                        "phase": session.phase or "intro",
                        "current_question_id": plan_qs[0]["id"] if plan_qs else None,
                        "current_question_text": plan_qs[0]["question"] if plan_qs else "",
                        "question_index": 0,
                        "follow_up_count": 0,
                        "difficulty": 2,
                    }
                )

            await append_turn(
                db,
                session_id,
                role="candidate",
                text=text,
                phase=session.phase,
                question_id=prev_q_id,
                stt_confidence=stt_confidence,
            )

            new_state = await graphs.turn_graph.ainvoke(turn_input, config=config)

            reply = new_state.get("reply") or "Thanks. Let's continue."
            new_phase = new_state.get("phase") or session.phase
            done = bool(new_state.get("done", False))
            notice = new_state.get("notice")
            session.phase = new_phase
            session.elapsed_seconds = elapsed
            if session.status == "active" and session.started_at is not None:
                session.started_at = utcnow()

            await append_turn(
                db,
                session_id,
                role="interviewer",
                text=reply,
                phase=new_phase,
                question_id=new_state.get("current_question_id"),
            )

            # Persist any newly appended evaluation
            all_evals = new_state.get("evaluations") or []
            if len(all_evals) > prev_eval_count:
                for ev in all_evals[prev_eval_count:]:
                    db.add(
                        EvaluationRecord(
                            session_id=session_id,
                            question_id=ev.get("question_id", "unknown"),
                            json=ev,
                        )
                    )

            if done:
                session.status = "completed"
                session.ended_at = utcnow()
                session.started_at = None
                session.ended_reason = new_state.get("ended_reason") or "completed"

            await db.commit()

            if done:
                schedule_report_generation(session_id)

            return {
                "reply": reply,
                "phase": new_phase,
                "question_id": new_state.get("current_question_id"),
                "current_question_text": new_state.get("current_question_text", ""),
                "done": done,
                "elapsed_seconds": elapsed,
                "time_remaining": max(0, settings.interview_target_minutes * 60 - elapsed),
                "notice": notice,
                "difficulty": new_state.get("difficulty", 2),
            }


async def end_session(session_id: str, reason: str = "candidate_ended") -> dict[str, Any]:
    factory = get_session_factory()
    async with get_session_lock(session_id):
        async with factory() as db:
            session = await db.get(InterviewSession, session_id)
            if not session:
                raise ValueError("Session not found")
            if session.status != "completed":
                session.elapsed_seconds = compute_elapsed_seconds(session)
                session.started_at = None
                session.ended_at = utcnow()
                session.status = "completed"
                session.phase = "closing"
                session.ended_reason = reason
                await db.commit()
    schedule_report_generation(session_id)
    return {"session_id": session_id, "status": "completed", "ended_reason": reason}


def schedule_report_generation(session_id: str) -> None:
    existing = _report_tasks.get(session_id)
    if existing and not existing.done():
        return
    task = asyncio.create_task(run_feedback_task(session_id))
    _report_tasks[session_id] = task


async def run_feedback_task(session_id: str) -> None:
    """Background task: runs Feedback graph and persists report JSON."""
    factory = get_session_factory()
    async with factory() as db:
        existing_report = await db.get(ReportRecord, session_id)
        if existing_report:
            return
        session = await db.get(InterviewSession, session_id)
        if not session:
            return

        plan_rec = await db.get(PlanRecord, session_id)
        plan_data = plan_rec.json if plan_rec else {}

        turns_res = await db.execute(
            select(TurnRecord)
            .where(TurnRecord.session_id == session_id)
            .order_by(TurnRecord.seq)
        )
        transcript = [
            {
                "seq": t.seq,
                "role": t.role,
                "text": t.text,
                "phase": t.phase,
                "question_id": t.question_id,
                "created_at": t.created_at.isoformat(),
            }
            for t in turns_res.scalars().all()
        ]

        evals_res = await db.execute(
            select(EvaluationRecord)
            .where(EvaluationRecord.session_id == session_id)
            .order_by(EvaluationRecord.id)
        )
        evaluations = [e.json for e in evals_res.scalars().all()]

        try:
            assert graphs.feedback_graph is not None
            result = await graphs.feedback_graph.ainvoke(
                {
                    "session_id": session_id,
                    "jd_text": session.jd_text,
                    "job": plan_data.get("job") or {},
                    "skill_match": plan_data.get("skill_match") or {},
                    "plan": plan_data.get("plan") or [],
                    "transcript": transcript,
                    "evaluations": evaluations,
                    "ended_reason": session.ended_reason,
                }
            )
            report = result["report"]
            switches = list(session.tab_switches or [])
            report["tab_switches"] = switches
            report["tab_switch_count"] = len(switches)
            report["elapsed_seconds"] = session.elapsed_seconds
            report["generated_at"] = utcnow().isoformat()
            db.add(ReportRecord(session_id=session_id, json=report))
            await db.commit()
            logger.info("Feedback report generated for session %s (overall=%s)", session_id, report.get("overall"))
        except Exception as exc:
            logger.exception("Feedback generation failed for session %s", session_id)
            fallback_report = {
                "session_id": session_id,
                "overall": None,
                "incomplete": True,
                "error": f"Report generation failed ({type(exc).__name__}): {exc}",
                "dimensions": {},
                "skills": [],
                "summary": "We could not finish generating AI feedback for this session. Please review your transcript below or retry.",
                "strengths": [],
                "improvements": [],
                "per_question": [],
                "study_plan": [],
                "transcript": transcript,
                "evaluations": evaluations,
                "tab_switches": list(session.tab_switches or []),
                "tab_switch_count": len(session.tab_switches or []),
                "note": "Practice feedback generated by AI — not a hiring decision.",
                "generated_at": utcnow().isoformat(),
            }
            db.add(ReportRecord(session_id=session_id, json=fallback_report))
            await db.commit()
