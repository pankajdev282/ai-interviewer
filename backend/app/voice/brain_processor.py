"""Custom Pipecat FrameProcessor wrapping the LangGraph interview turn graph.

Supports manual push-to-answer (Space bar start/stop):
- While the interviewer is speaking or thinking, candidate audio is ignored.
- Once the interviewer finishes the question, the processor emits
  `bot_state: "waiting_for_space"`.
- Pressing Space sends `answer_start` -> buffers Deepgram speech until
  the user presses Space again (`answer_submit`), then sends the combined
  transcript as a single answer to LangGraph.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

from ..services.interview_service import end_session, process_candidate_turn

logger = logging.getLogger(__name__)

try:
    from pipecat.frames.frames import (
        BotStartedSpeakingFrame,
        BotStoppedSpeakingFrame,
        EndFrame,
        Frame,
        InterimTranscriptionFrame,
        TTSSpeakFrame,
        TranscriptionFrame,
        UserStartedSpeakingFrame,
        UserStoppedSpeakingFrame,
        VADUserStartedSpeakingFrame,
        VADUserStoppedSpeakingFrame,
    )
    from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
    from pipecat.processors.frameworks.rtvi import RTVIServerMessageFrame

    PIPECAT_AVAILABLE = True
except ImportError:
    PIPECAT_AVAILABLE = False
    FrameProcessor = object  # type: ignore


class InterviewBrain(FrameProcessor):  # type: ignore[misc]
    """Processes candidate answers via LangGraph, pushes TTS, and emits UI state."""

    def __init__(
        self,
        session_id: str,
        target_seconds: int = 18 * 60,
        max_seconds: int = 20 * 60,
        manual_mode: bool = True,
    ):
        if not PIPECAT_AVAILABLE:
            raise RuntimeError("pipecat-ai is not installed. Install with: pip install -e '.[voice]'")
        super().__init__()
        self.session_id = session_id
        self.target_seconds = target_seconds
        self.max_seconds = max_seconds
        self.manual_mode = manual_mode
        self._bot_speaking = False
        self._thinking = False
        self._answering = False
        self._answer_buffer: list[str] = []
        self._last_interim = ""
        self._submit_lock = asyncio.Lock()
        self._last_question_text = ""

    async def _send_ui(self, event_type: str, data: dict[str, Any]) -> None:
        await self.push_frame(
            RTVIServerMessageFrame(data={"type": event_type, **data}),
            FrameDirection.DOWNSTREAM,
        )

    async def _speak_text(self, text: str) -> None:
        """Speak the entire turn as one TTSSpeakFrame so BotStoppedSpeaking fires once."""
        cleaned = (text or "").strip()
        if not cleaned:
            return
        await self.push_frame(TTSSpeakFrame(cleaned), FrameDirection.DOWNSTREAM)

    def _combined_preview(self, extra_interim: str = "") -> str:
        parts = list(self._answer_buffer)
        if extra_interim.strip():
            parts.append(extra_interim.strip())
        return " ".join(parts).strip()

    async def speak_opening(self, text: str, phase: str, time_remaining: int) -> None:
        self._last_question_text = text
        self._answering = False
        self._answer_buffer.clear()
        self._last_interim = ""
        await self._send_ui("phase", {"phase": phase})
        await self._send_ui("time_remaining", {"seconds": time_remaining})
        await self._send_ui("caption", {"role": "interviewer", "text": text, "final": True})
        await self._send_ui("bot_state", {"state": "speaking"})
        await self._speak_text(text)

    async def handle_client_message(self, payload: dict[str, Any]) -> None:
        msg_type = payload.get("type")

        if msg_type == "answer_start":
            if self._bot_speaking or self._thinking:
                return
            self._answering = True
            self._answer_buffer.clear()
            self._last_interim = ""
            await self._send_ui("bot_state", {"state": "answering"})
            return

        if msg_type == "answer_cancel":
            self._answering = False
            self._answer_buffer.clear()
            self._last_interim = ""
            await self._send_ui("caption", {"role": "candidate", "text": "", "final": True})
            await self._send_ui("bot_state", {"state": "waiting_for_space"})
            return

        if msg_type == "answer_submit":
            async with self._submit_lock:
                if not self._answering:
                    return
                # Brief grace window so Deepgram flushes the final trailing words
                await asyncio.sleep(0.45)
                final_text = " ".join(self._answer_buffer).strip() or self._last_interim.strip()
                self._answering = False
                self._answer_buffer.clear()
                self._last_interim = ""
                if not final_text:
                    await self._send_ui(
                        "notice",
                        {
                            "code": "no_speech",
                            "message": "No speech was detected. Press Space and speak your answer.",
                        },
                    )
                    await self._send_ui("bot_state", {"state": "waiting_for_space"})
                    return
                await self._handle_turn_text(final_text, source="voice")
            return

        if msg_type == "typed_answer":
            text = str(payload.get("text") or "").strip()
            if text:
                self._answering = False
                self._answer_buffer.clear()
                self._last_interim = ""
                await self._handle_turn_text(text, source="typed")
            return

        if msg_type == "repeat_question":
            self._answering = False
            self._answer_buffer.clear()
            self._last_interim = ""
            await self._handle_turn_text("can you repeat the question", source="button")
            return

        if msg_type == "end_interview":
            self._answering = False
            await end_session(self.session_id, reason="candidate_ended")
            await self._send_ui("interview_complete", {"session_id": self.session_id})
            await self.push_frame(EndFrame(), FrameDirection.DOWNSTREAM)

    async def _handle_turn_text(
        self,
        text: str,
        source: str = "voice",
        confidence: Optional[float] = None,
    ) -> None:
        self._thinking = True
        await self._send_ui("bot_state", {"state": "thinking"})
        await self._send_ui("caption", {"role": "candidate", "text": text, "final": True})

        filler_task = asyncio.create_task(self._delayed_filler())
        try:
            result = await process_candidate_turn(
                self.session_id,
                text,
                stt_confidence=confidence,
            )
        finally:
            if not filler_task.done():
                filler_task.cancel()
            self._thinking = False

        reply = result["reply"]
        phase = result["phase"]
        done = result["done"]
        notice = result.get("notice")

        self._last_question_text = result.get("current_question_text") or self._last_question_text
        await self._send_ui("phase", {"phase": phase})
        await self._send_ui("time_remaining", {"seconds": result["time_remaining"]})
        if notice:
            await self._send_ui("notice", {"code": notice, "message": notice.replace("_", " ")})
        await self._send_ui("caption", {"role": "interviewer", "text": reply, "final": True})
        await self._send_ui("bot_state", {"state": "speaking"})
        await self._speak_text(reply)

        if done:
            await self._send_ui("interview_complete", {"session_id": self.session_id})
            await asyncio.sleep(2.5)
            await self.push_frame(EndFrame(), FrameDirection.DOWNSTREAM)

    async def _delayed_filler(self) -> None:
        try:
            await asyncio.sleep(2.5)
            await self._speak_text("Let me think about that.")
        except asyncio.CancelledError:
            pass

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, (UserStartedSpeakingFrame, VADUserStartedSpeakingFrame)):
            # Only reflect speaking state while candidate has pressed Space to answer
            if not self.manual_mode or self._answering:
                await self._send_ui("bot_state", {"state": "answering" if self._answering else "listening"})

        elif isinstance(frame, InterimTranscriptionFrame):
            text = frame.text.strip()
            if text and self.manual_mode:
                if self._answering:
                    self._last_interim = text
                    preview = self._combined_preview(text)
                    await self._send_ui("caption", {"role": "candidate", "text": preview, "final": False})
            elif text:
                await self._send_ui("caption", {"role": "candidate", "text": text, "final": False})

        elif isinstance(frame, TranscriptionFrame):
            text = frame.text.strip()
            if self.manual_mode:
                if self._answering and text:
                    self._answer_buffer.append(text)
                    self._last_interim = ""
                    preview = self._combined_preview()
                    await self._send_ui("caption", {"role": "candidate", "text": preview, "final": False})
                # Always consume in InterviewBrain; never pass raw transcript to TTS
                return
            if self._bot_speaking and len(text.split()) < 2:
                return
            if text:
                await self._handle_turn_text(text, source="voice")
            return

        elif isinstance(frame, (UserStoppedSpeakingFrame, VADUserStoppedSpeakingFrame)):
            pass

        elif isinstance(frame, BotStartedSpeakingFrame):
            self._bot_speaking = True
            self._answering = False
            await self._send_ui("bot_state", {"state": "speaking"})

        elif isinstance(frame, BotStoppedSpeakingFrame):
            self._bot_speaking = False
            if not self._thinking:
                next_state = "waiting_for_space" if self.manual_mode else "listening"
                await self._send_ui("bot_state", {"state": next_state})

        await self.push_frame(frame, direction)
