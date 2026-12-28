"""Feedback graph nodes: score skills, deterministic totals, write feedback, verify quotes."""

from __future__ import annotations

import logging
from typing import Any

from ..llm import invoke_structured, load_prompt
from ..rules import compute_dimension_scores, verify_quote_in_transcript
from ..schemas import FeedbackWriterOutput, SkillScoringOutput
from ..state import FeedbackState

logger = logging.getLogger(__name__)


async def load_transcript(state: FeedbackState) -> dict[str, Any]:
    return {
        "transcript": state.get("transcript") or [],
        "evaluations": state.get("evaluations") or [],
    }


async def score_skills(state: FeedbackState) -> dict[str, Any]:
    evaluations = state.get("evaluations") or []
    if not evaluations:
        must_have = (state.get("job") or {}).get("must_have") or []
        return {
            "communication_score": None,
            "communication_rationale": "Not enough answered questions to evaluate communication.",
            "skills": [
                {"skill": s, "status": "not assessed", "evidence": "", "note": "Not asked during session."}
                for s in must_have
            ],
        }

    job = state.get("job") or {}
    must_have = job.get("must_have") or []
    result = await invoke_structured(
        SkillScoringOutput,
        (
            "You are evaluating a completed practice technical interview. "
            "Assess communication_score (0-5) based ONLY on clarity and structure, NOT accent or grammar. "
            "For each skill in the job's must-have list and any skills tested in evaluations, "
            "assign status: strong, adequate, weak, or not assessed. Mark unasked skills as 'not assessed'."
        ),
        (
            f"Job must-have skills: {must_have}\n"
            f"Evaluations: {evaluations}\n"
            f"<transcript>{state.get('transcript', [])}</transcript>"
        ),
        tier="strong",
        tags=["feedback", "score_skills"],
        metadata={"session_id": state.get("session_id", "")},
    )
    return {
        "communication_score": float(result.communication_score),
        "communication_rationale": result.communication_rationale,
        "skills": [s.model_dump() for s in result.skills],
    }


async def compute_totals(state: FeedbackState) -> dict[str, Any]:
    dims, overall, incomplete = compute_dimension_scores(
        state.get("evaluations") or [],
        state.get("communication_score"),
    )
    return {
        "dimensions": dims,
        "overall": overall,
        "incomplete": incomplete,
    }


async def write_feedback(state: FeedbackState) -> dict[str, Any]:
    system = load_prompt("feedback_writer")
    evaluations = state.get("evaluations") or []
    transcript = state.get("transcript") or []
    skill_match = state.get("skill_match") or {}
    overlap_note = ""
    if skill_match.get("overlap_ratio", 1.0) < 0.35:
        overlap_note = (
            f"\nNote: Resume had relatively low skill overlap with the JD "
            f"({round(skill_match.get('overlap_ratio', 0) * 100)}%). Mention this gently once.\n"
        )

    fb = await invoke_structured(
        FeedbackWriterOutput,
        system,
        (
            f"Overall score (0-100): {state.get('overall')}\n"
            f"Dimensions (0-5): {state.get('dimensions')}\n"
            f"Skills: {state.get('skills')}\n"
            f"Incomplete session (<3 scored answers): {state.get('incomplete')}\n"
            f"{overlap_note}"
            f"Evaluations: {evaluations}\n"
            f"<transcript>{transcript}</transcript>\n"
            "Return 3 strengths, 3 improvements (each with exact quote from candidate speech), "
            "per-question feedback with a stronger sample answer, and a 7-day study plan."
        ),
        tier="strong",
        tags=["feedback", "write_feedback"],
        metadata={"session_id": state.get("session_id", "")},
    )
    return {"feedback": fb.model_dump()}


async def verify_evidence(state: FeedbackState) -> dict[str, Any]:
    """Verify quoted evidence appears in candidate transcript turns."""
    transcript = state.get("transcript") or []
    candidate_blob = " ".join(
        t.get("text", "") for t in transcript if t.get("role") == "candidate"
    )
    fb = dict(state.get("feedback") or {})

    for key in ("strengths", "improvements"):
        checked = []
        for item in fb.get(key) or []:
            quote = item.get("quote", "")
            verified = verify_quote_in_transcript(quote, candidate_blob) if quote else False
            checked.append({**item, "verified": verified})
        fb[key] = checked

    return {"feedback": fb}


async def save_report(state: FeedbackState) -> dict[str, Any]:
    fb = state.get("feedback") or {}
    report = {
        "session_id": state.get("session_id"),
        "overall": state.get("overall"),
        "incomplete": state.get("incomplete", False),
        "ended_reason": state.get("ended_reason"),
        "dimensions": state.get("dimensions") or {},
        "communication_rationale": state.get("communication_rationale", ""),
        "skills": state.get("skills") or [],
        "summary": fb.get("summary", ""),
        "strengths": fb.get("strengths") or [],
        "improvements": fb.get("improvements") or [],
        "per_question": fb.get("per_question") or [],
        "study_plan": fb.get("study_plan") or [],
        "skill_match_note": (state.get("skill_match") or {}).get("note", ""),
        "transcript": state.get("transcript") or [],
        "evaluations": state.get("evaluations") or [],
        "note": "Practice feedback generated by AI — not a hiring decision.",
    }
    return {"report": report}
