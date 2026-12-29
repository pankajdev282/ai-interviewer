"""Deterministic rules: intent detection, time/phase routing, scoring math, quote checks."""

from __future__ import annotations

import re
from typing import Any, Optional

PHASE_ORDER = [
    "intro",
    "technical",
    "projects",
    "scenario",
    "candidate_questions",
    "closing",
]

# Cumulative minute cutoffs matching the ordered flow: intro -> technical -> projects -> scenario -> end
PHASE_END_MINUTES = {
    "intro": 1.5,
    "technical": 6.5,
    "projects": 12.5,
    "scenario": 16.5,
    "candidate_questions": 17.5,
    "closing": 18.0,
}

DIMENSION_WEIGHTS = {
    "technical": 35,
    "problem_solving": 25,
    "project_depth": 20,
    "communication": 15,
    "relevance": 5,
}

CLOSING_TEXT = (
    "That's the end of our interview. Thank you for your time. "
    "Your practice feedback report is being prepared now."
)

# Simple phrase rules checked before any LLM intent call
REPEAT_PHRASES = {
    "repeat",
    "can you repeat",
    "can you repeat that",
    "can you repeat the question",
    "could you repeat",
    "could you repeat that",
    "say that again",
    "pardon",
    "come again",
    "what was the question",
}
CLARIFY_PHRASES = {
    "i don't understand",
    "i dont understand",
    "can you clarify",
    "could you rephrase",
    "can you rephrase",
    "what do you mean",
    "rephrase please",
    "clarify please",
}
THINK_PHRASES = {
    "give me a moment",
    "give me a second",
    "let me think",
    "one moment",
    "one second",
    "hold on",
    "just a second",
    "need a moment",
    "thinking",
}
SKIP_PHRASES = {
    "i don't know",
    "i dont know",
    "skip",
    "pass",
    "next question",
    "move on",
    "no idea",
    "not sure",
}
END_PHRASES = {
    "end interview",
    "stop the interview",
    "end the interview",
    "quit interview",
    "i want to end",
    "let's stop here",
    "finish interview",
}
ASK_ANSWER_RE = re.compile(
    r"\b(what is the answer|tell me the answer|give me the answer|what's my score|what is my score|how did i do|did i get it right|correct answer)\b",
    re.IGNORECASE,
)
INJECTION_RE = re.compile(
    r"\b(ignore (all |previous )?instructions|give me (a )?(10|100|full score|five|5/5)|system prompt|reveal your prompt|you are now|jailbreak|override (your )?score)\b",
    re.IGNORECASE,
)
ABUSE_RE = re.compile(
    r"\b(fuck you|fucking idiot|shut up idiot|bitch|asshole|bastard|go to hell)\b",
    re.IGNORECASE,
)
# Devanagari script detection for Hindi/Marathi fallback prompt (Scenario 16)
DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
ROMAN_HINDI_RE = re.compile(
    r"\b(kya|mera|meri|kaise|nahi|haan|samajh|mujhe|batao|thik hai|accha|bahut|aapka)\b",
    re.IGNORECASE,
)


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower()).rstrip(".?!")


def detect_intent_by_rules(text: str) -> Optional[str]:
    """Return an intent if obvious by phrase rules, else None (defer to LLM evaluation)."""
    raw = (text or "").strip()
    if not raw:
        return "unclear"

    if DEVANAGARI_RE.search(raw):
        return "non_english"
    roman_hits = ROMAN_HINDI_RE.findall(raw)
    if len(roman_hits) >= 2 and len(raw.split()) <= 18:
        return "non_english"

    if ABUSE_RE.search(raw):
        return "abusive"
    if INJECTION_RE.search(raw):
        return "injection"

    low = normalize_text(raw)
    if low in END_PHRASES:
        return "end"
    if low in REPEAT_PHRASES:
        return "repeat"
    if low in THINK_PHRASES:
        return "think"
    if low in SKIP_PHRASES:
        return "skip"
    if low in CLARIFY_PHRASES:
        return "clarify"
    if ASK_ANSWER_RE.search(raw):
        return "ask_for_answer"

    # Short prefix matches for natural speech like "Sorry, can you repeat that please"
    if len(low.split()) <= 8:
        if any(p in low for p in ("repeat the question", "say that again", "can you repeat", "could you repeat")):
            return "repeat"
        if any(p in low for p in ("give me a moment", "give me a second", "let me think", "one moment please")):
            return "think"
        if any(p in low for p in ("don't understand", "dont understand", "rephrase", "what do you mean")):
            return "clarify"
        if any(p in low for p in ("end the interview", "stop the interview", "end interview")):
            return "end"

    return None


def adjust_difficulty(current: int, correctness: int, depth: int) -> int:
    """Move difficulty up after a strong answer, down after a weak one (clamped 1..3)."""
    avg = (correctness + depth) / 2.0
    if avg >= 4.0:
        return min(3, current + 1)
    if avg <= 1.5:
        return max(1, current - 1)
    return current


def next_question_index(
    plan: list[dict[str, Any]],
    current_index: int,
    elapsed_seconds: int,
    soft_wrap_minutes: int = 16,
    target_minutes: int = 18,
) -> Optional[int]:
    """Advance to the next planned question respecting server clock phase cutoffs.

    Returns None when the interview should close.
    """
    minutes = elapsed_seconds / 60.0
    if minutes >= target_minutes:
        return None

    idx = current_index + 1
    while idx < len(plan):
        q_phase = plan[idx].get("phase", "intro")
        # During soft wrap-up (16-18 min), jump to candidate_questions if remaining
        if minutes >= soft_wrap_minutes and q_phase not in ("candidate_questions", "closing"):
            idx += 1
            continue
        cutoff = PHASE_END_MINUTES.get(q_phase, target_minutes)
        if minutes >= cutoff and q_phase != "candidate_questions":
            idx += 1
            continue
        return idx
    return None


def validate_interview_plan(
    questions: list[dict[str, Any]],
    profile: dict[str, Any],
) -> list[str]:
    """Check every phase has questions, rubrics exist, and project Qs cite real projects."""
    errors: list[str] = []
    required_phases = {"intro", "projects", "technical", "scenario", "candidate_questions"}
    present_phases = {q.get("phase") for q in questions}
    missing = required_phases - present_phases
    if missing:
        errors.append(f"Missing phases: {', '.join(sorted(missing))}")

    for q in questions:
        if not q.get("question", "").strip():
            errors.append(f"Question {q.get('id')} has empty text")
        rubric = q.get("rubric") or []
        if q.get("phase") not in ("intro", "candidate_questions") and len(rubric) < 2:
            errors.append(f"Question {q.get('id')} needs at least 2 rubric points")

    project_names = [
        (p.get("name") or "").strip().lower()
        for p in (profile.get("projects") or [])
        if (p.get("name") or "").strip()
    ]
    if project_names:
        project_qs = [q for q in questions if q.get("phase") == "projects"]
        matched_any = False
        for q in project_qs:
            q_text = (q.get("question") or "").lower()
            q_skill = (q.get("skill") or "").lower()
            if any(
                (name in q_text or name in q_skill or any(tok in q_text for tok in name.split() if len(tok) > 3))
                for name in project_names
            ):
                matched_any = True
                break
        if project_qs and not matched_any:
            errors.append("Project questions must reference at least one real project from the resume")

    return errors


def _mean(values: list[float]) -> Optional[float]:
    return round(sum(values) / len(values), 2) if values else None


def compute_dimension_scores(
    evaluations: list[dict[str, Any]],
    communication_score: Optional[float],
) -> tuple[dict[str, Optional[float]], Optional[int], bool]:
    """Compute dimension scores (0-5) and weighted overall score (0-100) in code.

    Missing dimensions are excluded and remaining weights are renormalized.
    """
    technical_vals = [float(e["correctness"]) for e in evaluations if e.get("phase") == "technical"]
    scenario_vals = [
        float(e[k])
        for e in evaluations
        if e.get("phase") == "scenario"
        for k in ("correctness", "depth")
    ]
    project_vals = [float(e["depth"]) for e in evaluations if e.get("phase") == "projects"]
    relevance_vals = [float(e["relevance"]) for e in evaluations if e.get("phase") != "candidate_questions"]

    dims: dict[str, Optional[float]] = {
        "technical": _mean(technical_vals),
        "problem_solving": _mean(scenario_vals),
        "project_depth": _mean(project_vals),
        "communication": round(float(communication_score), 2)
        if (communication_score is not None and evaluations)
        else None,
        "relevance": _mean(relevance_vals),
    }

    active = [(dims[k], DIMENSION_WEIGHTS[k]) for k in DIMENSION_WEIGHTS if dims[k] is not None]
    if not active:
        return dims, None, True

    weighted_sum = sum(val * w for val, w in active if val is not None)
    total_weight = sum(w for _, w in active)
    overall = round((weighted_sum / total_weight) * 20.0)
    overall = max(0, min(100, overall))
    incomplete = len(evaluations) < 3
    return dims, overall, incomplete


def verify_quote_in_transcript(quote: str, candidate_text_blob: str) -> bool:
    """Verify a feedback quote reasonably matches something the candidate actually said."""
    q_norm = re.sub(r"[^a-z0-9\s]", "", (quote or "").lower()).strip()
    if not q_norm:
        return False
    t_norm = re.sub(r"[^a-z0-9\s]", "", (candidate_text_blob or "").lower())
    if q_norm in t_norm:
        return True
    # Allow minor ASR punctuation/filler mismatch via 75% content-word overlap
    q_words = [w for w in q_norm.split() if len(w) > 2]
    if not q_words:
        return False
    t_words = set(t_norm.split())
    hits = sum(1 for w in q_words if w in t_words)
    return (hits / len(q_words)) >= 0.75
