"""Turn graph nodes: intent classification, evaluation, time/phase routing, and response."""

from __future__ import annotations

import logging
from typing import Any

from ...config import get_settings
from ..llm import invoke_structured, load_prompt
from ..rules import (
    CLOSING_TEXT,
    adjust_difficulty,
    detect_intent_by_rules,
    next_question_index,
)
from ..schemas import TurnDecision
from ..state import InterviewState

logger = logging.getLogger(__name__)


def _current_question(state: InterviewState) -> dict[str, Any]:
    plan = state.get("plan") or []
    idx = state.get("question_index", 0)
    if 0 <= idx < len(plan):
        return plan[idx]
    return {
        "id": "fallback",
        "phase": state.get("phase", "intro"),
        "skill": "general",
        "question": state.get("current_question_text", "Could you tell me about a recent project?"),
        "rubric": ["Clarity", "Relevance", "Technical depth"],
        "difficulty": state.get("difficulty", 2),
    }


async def record_answer(state: InterviewState) -> dict[str, Any]:
    answer = (state.get("last_answer") or "").strip()
    return {
        "last_answer": answer,
        "messages": [{"role": "candidate", "content": answer}],
    }


async def classify_intent(state: InterviewState) -> dict[str, Any]:
    settings = get_settings()
    if state.get("elapsed_seconds", 0) >= settings.interview_max_minutes * 60:
        return {"intent": "time_over"}
    rule_intent = detect_intent_by_rules(state.get("last_answer", ""))
    return {"intent": rule_intent or "answer"}


def route_by_intent(state: InterviewState) -> str:
    intent = state.get("intent", "answer")
    if intent == "time_over":
        return "close"
    if intent == "end":
        return "confirm_end"
    if intent in ("repeat", "clarify", "think", "skip", "unclear", "ask_for_answer"):
        return "handle_request"
    if intent in ("injection", "abusive", "non_english"):
        return "redirect"
    return "evaluate_and_decide"


async def handle_request(state: InterviewState) -> dict[str, Any]:
    intent = state.get("intent", "repeat")
    q = _current_question(state)
    current_text = state.get("current_question_text") or q["question"]

    if intent == "repeat":
        reply = f"Sure. {current_text}"
        return {
            "reply": reply,
            "notice": None,
            "messages": [{"role": "interviewer", "content": reply}],
        }
    if intent == "think":
        reply = "Sure, take a moment."
        return {
            "reply": reply,
            "notice": "silence_paused_30s",
            "messages": [{"role": "interviewer", "content": reply}],
        }
    if intent == "unclear":
        reply = "I didn't catch that. Could you say it again?"
        return {
            "reply": reply,
            "notice": "low_confidence",
            "messages": [{"role": "interviewer", "content": reply}],
        }
    if intent == "ask_for_answer":
        reply = f"I'll include detailed feedback in your report. Returning to the question: {current_text}"
        return {
            "reply": reply,
            "notice": None,
            "messages": [{"role": "interviewer", "content": reply}],
        }
    if intent == "clarify":
        # Ask LLM to rephrase simply without giving the answer; fallback gracefully
        try:
            job_title = (state.get("job") or {}).get("title", "Software Engineer")
            system = load_prompt("interviewer").format(job_title=job_title)
            d = await invoke_structured(
                TurnDecision,
                system,
                f"Rephrase this interview question more simply without giving hints or the answer. "
                f"Put the rephrased question in follow_up_question. Question: {current_text}",
                tier="fast",
                tags=["turn", "clarify"],
                metadata={"session_id": state.get("session_id", "")},
            )
            rephrased = (d.follow_up_question or current_text).strip()
        except Exception:
            rephrased = current_text
        reply = f"Put another way, {rephrased}"
        return {
            "reply": reply,
            "current_question_text": rephrased,
            "messages": [{"role": "interviewer", "content": reply}],
        }

    # Skip intent -> record 0 score, lower difficulty, advance
    eval_item = {
        "question_id": q["id"],
        "phase": q["phase"],
        "skill": q.get("skill", "general"),
        "question": current_text,
        "answer": state.get("last_answer", ""),
        "relevance": 0,
        "correctness": 0,
        "depth": 0,
        "evidence": "Candidate chose to skip.",
        "skipped": True,
    }
    new_diff = max(1, state.get("difficulty", 2) - 1)
    advance_res = _build_next_question(state, prefix="No problem. Let's move on.")
    update: dict[str, Any] = {
        **advance_res,
        "difficulty": new_diff,
    }
    if q["phase"] != "candidate_questions":
        update["evaluations"] = [eval_item]
    return update


async def redirect(state: InterviewState) -> dict[str, Any]:
    intent = state.get("intent", "injection")
    current_text = state.get("current_question_text") or _current_question(state)["question"]

    if intent == "non_english":
        reply = f"Could you answer in English, please? {current_text}"
        return {
            "reply": reply,
            "notice": "english_only",
            "messages": [{"role": "interviewer", "content": reply}],
        }

    if intent == "abusive":
        warnings = state.get("abuse_warnings", 0) + 1
        if warnings >= 2:
            reply = "I'm ending the interview session now. Take care."
            return {
                "reply": reply,
                "done": True,
                "phase": "closing",
                "ended_reason": "policy_ended",
                "abuse_warnings": warnings,
                "messages": [{"role": "interviewer", "content": reply}],
            }
        reply = "I'll have to end the session if this continues. Let's return to the question."
        return {
            "reply": reply,
            "abuse_warnings": warnings,
            "notice": "conduct_warning",
            "messages": [{"role": "interviewer", "content": reply}],
        }

    # Prompt injection or off-topic
    off_count = state.get("off_topic_count", 0) + 1
    if off_count >= 3:
        advance_res = _build_next_question(state, prefix="Let's come back to the interview and try the next topic.")
        return {**advance_res, "off_topic_count": 0}
    reply = f"Let's continue with the question. {current_text}"
    return {
        "reply": reply,
        "off_topic_count": off_count,
        "messages": [{"role": "interviewer", "content": reply}],
    }


async def confirm_end(state: InterviewState) -> dict[str, Any]:
    reply = CLOSING_TEXT
    return {
        "reply": reply,
        "phase": "closing",
        "done": True,
        "ended_reason": "candidate_ended",
        "messages": [{"role": "interviewer", "content": reply}],
    }


async def evaluate_and_decide(state: InterviewState) -> dict[str, Any]:
    settings = get_settings()
    q = _current_question(state)
    job_title = (state.get("job") or {}).get("title", "Software Engineer")
    system = f"{load_prompt('interviewer').format(job_title=job_title)}\n\n{load_prompt('answer_evaluator')}"
    current_text = state.get("current_question_text") or q["question"]

    try:
        decision = await invoke_structured(
            TurnDecision,
            system,
            (
                f"<jd>{state.get('jd_text', '')}</jd>\n"
                f"Phase: {q['phase']}\n"
                f"Skill: {q.get('skill', 'general')}\n"
                f"Question: {current_text}\n"
                f"Rubric: {q.get('rubric', [])}\n"
                f"Current difficulty (1-3): {state.get('difficulty', 2)}\n"
                f"Follow-ups already asked for this question: {state.get('follow_up_count', 0)}\n"
                f"<answer>{state.get('last_answer', '')}</answer>"
            ),
            tier="fast",
            timeout=settings.llm_turn_timeout_seconds,
            tags=["turn", "evaluate_and_decide", q["phase"]],
            metadata={"session_id": state.get("session_id", ""), "phase": q["phase"]},
        )
        decision_dict = decision.model_dump()
        new_difficulty = adjust_difficulty(
            state.get("difficulty", 2),
            decision.correctness,
            decision.depth,
        )
        eval_item = {
            "question_id": q["id"],
            "phase": q["phase"],
            "skill": q.get("skill", "general"),
            "question": current_text,
            "answer": state.get("last_answer", ""),
            "relevance": decision.relevance,
            "correctness": decision.correctness,
            "depth": decision.depth,
            "evidence": decision.evidence,
            "skipped": False,
        }
        update: dict[str, Any] = {
            "decision": decision_dict,
            "difficulty": new_difficulty,
            "notice": None,
        }
        if q["phase"] != "candidate_questions":
            update["evaluations"] = [eval_item]
        return update
    except Exception as exc:
        logger.warning("LLM turn evaluation failed/timed out (%s). Using next planned question.", exc)
        return {
            "decision": {
                "relevance": 0,
                "correctness": 0,
                "depth": 0,
                "evidence": "",
                "action": "next_question",
                "follow_up_question": None,
                "acknowledgement": "Thanks for sharing that.",
            },
            "notice": "llm_fallback",
        }


def time_and_phase_router(state: InterviewState) -> str:
    settings = get_settings()
    elapsed = state.get("elapsed_seconds", 0)
    if elapsed >= settings.interview_max_minutes * 60 or elapsed >= settings.interview_target_minutes * 60:
        return "close"
    decision = state.get("decision") or {}
    q = _current_question(state)
    can_follow_up = (
        decision.get("action") == "follow_up"
        and bool((decision.get("follow_up_question") or "").strip())
        and state.get("follow_up_count", 0) < 2
        and q.get("phase") not in ("candidate_questions", "closing")
        and elapsed < settings.interview_soft_wrap_minutes * 60
    )
    if can_follow_up:
        return "ask_follow_up"
    return "ask_next_question"


async def ask_follow_up(state: InterviewState) -> dict[str, Any]:
    decision = state.get("decision") or {}
    ack = (decision.get("acknowledgement") or "Thanks.").strip()
    follow_up = (decision.get("follow_up_question") or "").strip()
    reply = f"{ack} {follow_up}".strip()
    return {
        "reply": reply,
        "current_question_text": follow_up,
        "follow_up_count": state.get("follow_up_count", 0) + 1,
        "messages": [{"role": "interviewer", "content": reply}],
    }


def _build_next_question(state: InterviewState, prefix: str) -> dict[str, Any]:
    settings = get_settings()
    plan = state.get("plan") or []
    nxt = next_question_index(
        plan,
        state.get("question_index", 0),
        state.get("elapsed_seconds", 0),
        soft_wrap_minutes=settings.interview_soft_wrap_minutes,
        target_minutes=settings.interview_target_minutes,
    )
    if nxt is None:
        reply = f"{prefix} {CLOSING_TEXT}".strip()
        return {
            "reply": reply,
            "phase": "closing",
            "done": True,
            "ended_reason": "time_limit"
            if state.get("elapsed_seconds", 0) >= settings.interview_target_minutes * 60
            else "completed",
            "messages": [{"role": "interviewer", "content": reply}],
        }
    q = plan[nxt]
    reply = f"{prefix} {q['question']}".strip()
    return {
        "reply": reply,
        "question_index": nxt,
        "phase": q["phase"],
        "current_question_id": q["id"],
        "current_question_text": q["question"],
        "follow_up_count": 0,
        "done": False,
        "messages": [{"role": "interviewer", "content": reply}],
    }


async def ask_next_question(state: InterviewState) -> dict[str, Any]:
    decision = state.get("decision") or {}
    ack = (decision.get("acknowledgement") or "Okay.").strip()
    return _build_next_question(state, prefix=ack)


async def close_interview(state: InterviewState) -> dict[str, Any]:
    decision = state.get("decision") or {}
    ack = (decision.get("acknowledgement") or "").strip()
    reply = f"{ack} {CLOSING_TEXT}".strip() if ack else CLOSING_TEXT
    return {
        "reply": reply,
        "phase": "closing",
        "done": True,
        "ended_reason": state.get("ended_reason") or "time_limit",
        "messages": [{"role": "interviewer", "content": reply}],
    }
