"""Pipecat SmallWebRTC voice pipeline builder (compatible with pipecat-ai 1.19+)."""

from __future__ import annotations

import logging
from typing import Any

from ..config import get_settings
from ..services.interview_service import start_or_resume_session
from .brain_processor import InterviewBrain, PIPECAT_AVAILABLE
from .services import create_stt, create_tts, create_vad_analyzer

logger = logging.getLogger(__name__)


def is_voice_runtime_available() -> bool:
    if not PIPECAT_AVAILABLE:
        return False
    try:
        from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequestHandler  # noqa: F401
        return True
    except ImportError:
        return False


async def run_voice_pipeline(session_id: str, webrtc_connection: Any) -> None:
    """Attach a Pipecat pipeline to an accepted SmallWebRTC connection."""
    from pipecat.pipeline.pipeline import Pipeline
    from pipecat.pipeline.runner import PipelineRunner
    from pipecat.pipeline.task import PipelineParams, PipelineTask
    from pipecat.processors.audio.vad_processor import VADProcessor
    from pipecat.transports.base_transport import TransportParams
    from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport

    settings = get_settings()
    vad = create_vad_analyzer()
    vad_processor = VADProcessor(vad_analyzer=vad)
    transport = SmallWebRTCTransport(
        webrtc_connection=webrtc_connection,
        params=TransportParams(
            audio_in_enabled=True,
            audio_out_enabled=True,
        ),
    )
    stt = create_stt()
    tts = create_tts()
    brain = InterviewBrain(
        session_id=session_id,
        target_seconds=settings.interview_target_minutes * 60,
        max_seconds=settings.interview_max_minutes * 60,
    )

    pipeline = Pipeline(
        [
            transport.input(),
            vad_processor,
            stt,
            brain,
            tts,
            transport.output(),
        ]
    )

    task = PipelineTask(
        pipeline,
        params=PipelineParams(
            enable_metrics=True,
            enable_usage_metrics=True,
        ),
    )

    opened = False

    if task.rtvi is not None:
        @task.rtvi.event_handler("on_client_ready")
        async def on_client_ready(rtvi_proc):
            nonlocal opened
            if opened:
                return
            opened = True
            logger.info("Voice client ready for session %s — speaking opening.", session_id)
            start_info = await start_or_resume_session(session_id, mode="voice")
            await brain.speak_opening(
                text=start_info["reply"],
                phase=start_info["phase"],
                time_remaining=start_info["time_remaining"],
            )

        @task.rtvi.event_handler("on_client_message")
        async def on_client_message(rtvi_proc, message):
            payload = getattr(message, "data", message) or {}
            if isinstance(payload, dict):
                await brain.handle_client_message(payload)

    @transport.event_handler("on_client_connected")
    async def on_client_connected(transport_obj, client):
        logger.info("WebRTC client connected for session %s", session_id)

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport_obj, client):
        logger.info("WebRTC client disconnected for session %s", session_id)
        await task.cancel()

    runner = PipelineRunner(handle_sigint=False)
    await runner.run(task)
