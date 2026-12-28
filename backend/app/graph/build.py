"""Compile the three LangGraph state machines (Preparation, Turn, Feedback)."""

from __future__ import annotations

from typing import Any, Optional

from langgraph.graph import END, START, StateGraph

from .nodes import feedback as fb_nodes
from .nodes import preparation as prep_nodes
from .nodes import turn as turn_nodes
from .state import FeedbackState, InterviewState, PreparationState


def build_preparation_graph(checkpointer: Any = None):
    builder = StateGraph(PreparationState)
    builder.add_node("parse_resume", prep_nodes.parse_resume)
    builder.add_node("parse_jd", prep_nodes.parse_jd)
    builder.add_node("match_skills", prep_nodes.match_skills)
    builder.add_node("generate_plan", prep_nodes.generate_plan)
    builder.add_node("validate_plan", prep_nodes.validate_plan)

    # Parallel parsing of resume and JD
    builder.add_edge(START, "parse_resume")
    builder.add_edge(START, "parse_jd")
    builder.add_edge("parse_resume", "match_skills")
    builder.add_edge("parse_jd", "match_skills")
    builder.add_edge("match_skills", "generate_plan")
    builder.add_edge("generate_plan", "validate_plan")
    builder.add_conditional_edges(
        "validate_plan",
        prep_nodes.should_retry_plan,
        {"retry": "generate_plan", "done": END},
    )
    return builder.compile(checkpointer=checkpointer)


def build_turn_graph(checkpointer: Any = None):
    builder = StateGraph(InterviewState)
    builder.add_node("record_answer", turn_nodes.record_answer)
    builder.add_node("classify_intent", turn_nodes.classify_intent)
    builder.add_node("evaluate_and_decide", turn_nodes.evaluate_and_decide)
    builder.add_node("handle_request", turn_nodes.handle_request)
    builder.add_node("redirect", turn_nodes.redirect)
    builder.add_node("confirm_end", turn_nodes.confirm_end)
    builder.add_node("ask_follow_up", turn_nodes.ask_follow_up)
    builder.add_node("ask_next_question", turn_nodes.ask_next_question)
    builder.add_node("close", turn_nodes.close_interview)

    builder.add_edge(START, "record_answer")
    builder.add_edge("record_answer", "classify_intent")
    builder.add_conditional_edges(
        "classify_intent",
        turn_nodes.route_by_intent,
        {
            "evaluate_and_decide": "evaluate_and_decide",
            "handle_request": "handle_request",
            "redirect": "redirect",
            "confirm_end": "confirm_end",
            "close": "close",
        },
    )
    builder.add_conditional_edges(
        "evaluate_and_decide",
        turn_nodes.time_and_phase_router,
        {
            "ask_follow_up": "ask_follow_up",
            "ask_next_question": "ask_next_question",
            "close": "close",
        },
    )
    for terminal in ("handle_request", "redirect", "confirm_end", "ask_follow_up", "ask_next_question", "close"):
        builder.add_edge(terminal, END)

    return builder.compile(checkpointer=checkpointer)


def build_feedback_graph(checkpointer: Any = None):
    builder = StateGraph(FeedbackState)
    builder.add_node("load_transcript", fb_nodes.load_transcript)
    builder.add_node("score_skills", fb_nodes.score_skills)
    builder.add_node("compute_totals", fb_nodes.compute_totals)
    builder.add_node("write_feedback", fb_nodes.write_feedback)
    builder.add_node("verify_evidence", fb_nodes.verify_evidence)
    builder.add_node("save_report", fb_nodes.save_report)

    builder.add_edge(START, "load_transcript")
    builder.add_edge("load_transcript", "score_skills")
    builder.add_edge("score_skills", "compute_totals")
    builder.add_edge("compute_totals", "write_feedback")
    builder.add_edge("write_feedback", "verify_evidence")
    builder.add_edge("verify_evidence", "save_report")
    builder.add_edge("save_report", END)
    return builder.compile(checkpointer=checkpointer)


class GraphRegistry:
    """Holds compiled graphs bound to the application checkpointer."""

    def __init__(self) -> None:
        self.prep_graph: Optional[Any] = None
        self.turn_graph: Optional[Any] = None
        self.feedback_graph: Optional[Any] = None

    def init(self, checkpointer: Any = None) -> None:
        self.prep_graph = build_preparation_graph()
        self.turn_graph = build_turn_graph(checkpointer=checkpointer)
        self.feedback_graph = build_feedback_graph()


graphs = GraphRegistry()
