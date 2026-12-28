"""LangGraph TypedDict states for Preparation, Turn, and Feedback graphs."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Optional, TypedDict


class PreparationState(TypedDict, total=False):
    session_id: str
    resume_text: str
    jd_text: str
    profile: dict[str, Any]
    job: dict[str, Any]
    skill_match: dict[str, Any]
    plan: list[dict[str, Any]]
    validation_errors: list[str]
    attempts: int
    valid: bool
    opening: str


class InterviewState(TypedDict, total=False):
    session_id: str
    jd_text: str
    profile: dict[str, Any]
    job: dict[str, Any]
    plan: list[dict[str, Any]]
    phase: str
    current_question_id: Optional[str]
    current_question_text: str
    question_index: int
    follow_up_count: int
    difficulty: int  # 1 to 3
    elapsed_seconds: int  # Always set by server clock
    last_answer: str
    intent: str
    decision: dict[str, Any]
    off_topic_count: int
    abuse_warnings: int
    silence_count: int
    messages: Annotated[list[dict[str, Any]], operator.add]
    evaluations: Annotated[list[dict[str, Any]], operator.add]
    ended_reason: Optional[str]
    done: bool
    reply: str
    notice: Optional[str]


class FeedbackState(TypedDict, total=False):
    session_id: str
    jd_text: str
    job: dict[str, Any]
    skill_match: dict[str, Any]
    plan: list[dict[str, Any]]
    transcript: list[dict[str, Any]]
    evaluations: list[dict[str, Any]]
    ended_reason: Optional[str]
    communication_score: Optional[float]
    communication_rationale: str
    skills: list[dict[str, Any]]
    dimensions: dict[str, Optional[float]]
    overall: Optional[int]
    incomplete: bool
    feedback: dict[str, Any]
    report: dict[str, Any]
