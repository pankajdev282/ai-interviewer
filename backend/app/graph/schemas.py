"""Pydantic schemas shared across the preparation, turn, and feedback graphs."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

Phase = Literal[
    "intro",
    "projects",
    "technical",
    "scenario",
    "candidate_questions",
    "closing",
]

SkillStatus = Literal["strong", "adequate", "weak", "not assessed"]


class ProjectItem(BaseModel):
    name: str
    summary: str = ""
    technologies: list[str] = Field(default_factory=list)


class CandidateProfile(BaseModel):
    name: str = ""
    skills: list[str] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    experience_years: Optional[float] = None
    experience_summary: str = ""


class JobProfile(BaseModel):
    title: str = "Software Engineer"
    must_have: list[str] = Field(default_factory=list)
    nice_to_have: list[str] = Field(default_factory=list)
    seniority: str = "mid"
    responsibilities: list[str] = Field(default_factory=list)


class SkillMatchResult(BaseModel):
    matched_skills: list[str] = Field(default_factory=list)
    missing_must_have: list[str] = Field(default_factory=list)
    overlap_ratio: float = Field(default=0.5, ge=0.0, le=1.0)
    note: str = ""


class PlannedQuestion(BaseModel):
    id: str
    phase: Literal["intro", "projects", "technical", "scenario", "candidate_questions"]
    skill: str
    question: str
    rubric: list[str] = Field(default_factory=list)
    difficulty: int = Field(default=2, ge=1, le=3)


class InterviewPlan(BaseModel):
    questions: list[PlannedQuestion]


class TurnDecision(BaseModel):
    relevance: int = Field(ge=0, le=5)
    correctness: int = Field(ge=0, le=5)
    depth: int = Field(ge=0, le=5)
    evidence: str = ""
    action: Literal["follow_up", "next_question"] = "next_question"
    follow_up_question: Optional[str] = None
    acknowledgement: str = "Thanks for sharing that."


class IntentClassification(BaseModel):
    intent: Literal[
        "answer",
        "repeat",
        "clarify",
        "think",
        "skip",
        "off_topic",
        "injection",
        "abusive",
        "ask_for_answer",
        "end",
    ] = "answer"


class AnswerEvaluation(BaseModel):
    question_id: str
    phase: str
    skill: str
    question: str
    answer: str
    relevance: int = Field(ge=0, le=5)
    correctness: int = Field(ge=0, le=5)
    depth: int = Field(ge=0, le=5)
    evidence: str = ""
    skipped: bool = False


class SkillAssessment(BaseModel):
    skill: str
    status: SkillStatus
    evidence: str = ""
    note: str = ""


class QuoteItem(BaseModel):
    point: str
    quote: str = ""
    verified: bool = True


class QuestionFeedback(BaseModel):
    question_id: str = ""
    phase: str = ""
    skill: str = ""
    question: str
    score_summary: str = ""
    feedback: str
    better_answer: str = ""


class StudyDay(BaseModel):
    day: int = Field(ge=1, le=7)
    focus: str
    tasks: list[str] = Field(default_factory=list)


class SkillScoringOutput(BaseModel):
    communication_score: int = Field(ge=0, le=5)
    communication_rationale: str = ""
    skills: list[SkillAssessment] = Field(default_factory=list)


class FeedbackWriterOutput(BaseModel):
    summary: str
    strengths: list[QuoteItem] = Field(default_factory=list)
    improvements: list[QuoteItem] = Field(default_factory=list)
    per_question: list[QuestionFeedback] = Field(default_factory=list)
    study_plan: list[StudyDay] = Field(default_factory=list)
