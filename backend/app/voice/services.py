"""Swappable STT / TTS / VAD factories (Section 3)."""

from __future__ import annotations

from ..config import get_settings


def create_stt():
    """Create streaming Deepgram Nova-3 STT service."""
    from pipecat.services.deepgram.stt import DeepgramSTTService

    settings = get_settings()
    if not settings.deepgram_api_key:
        raise RuntimeError("DEEPGRAM_API_KEY is required for voice mode.")

    # Use Settings dataclass if supported in the installed Pipecat version, else kwargs
    if hasattr(DeepgramSTTService, "Settings"):
        return DeepgramSTTService(
            api_key=settings.deepgram_api_key,
            settings=DeepgramSTTService.Settings(
                model=settings.stt_model,
                language=settings.stt_language,
                punctuate=True,
                smart_format=True,
                interim_results=True,
            ),
        )
    return DeepgramSTTService(api_key=settings.deepgram_api_key)


def create_tts():
    """Create streaming Deepgram Aura-2 TTS service."""
    from pipecat.services.deepgram.tts import DeepgramTTSService

    settings = get_settings()
    if not settings.deepgram_api_key:
        raise RuntimeError("DEEPGRAM_API_KEY is required for voice mode.")

    voice = settings.tts_voice or "aura-2-thalia-en"
    if hasattr(DeepgramTTSService, "Settings"):
        return DeepgramTTSService(
            api_key=settings.deepgram_api_key,
            settings=DeepgramTTSService.Settings(voice=voice),
        )
    return DeepgramTTSService(api_key=settings.deepgram_api_key, voice=voice)


def create_vad_analyzer():
    """Create Silero VAD analyzer for turn detection and barge-in."""
    from pipecat.audio.vad.silero import SileroVADAnalyzer
    from pipecat.audio.vad.vad_analyzer import VADParams

    return SileroVADAnalyzer(params=VADParams(stop_secs=0.7, min_volume=0.5))
