"""Swappable STT / TTS / VAD factories supporting Sarvam AI and Deepgram."""

from __future__ import annotations

from ..config import get_settings


def _use_sarvam() -> bool:
    settings = get_settings()
    provider = settings.voice_provider.strip().lower()
    if provider == "sarvam":
        return True
    if provider == "deepgram":
        return False
    return bool(settings.sarvam_api_key.strip() and not settings.deepgram_api_key.strip())


def create_stt():
    """Create streaming Deepgram STT service."""
    settings = get_settings()
    from pipecat.services.deepgram.stt import DeepgramSTTService

    if not settings.deepgram_api_key:
        raise RuntimeError("DEEPGRAM_API_KEY is required for Deepgram STT.")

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
    """Create streaming Sarvam AI TTS service."""
    settings = get_settings()
    from pipecat.services.sarvam.tts import SarvamTTSService

    if not settings.sarvam_api_key:
        raise RuntimeError("SARVAM_API_KEY is required for Sarvam TTS.")

    return SarvamTTSService(
        api_key=settings.sarvam_api_key,
        settings=SarvamTTSService.Settings(
            model=settings.sarvam_tts_model,
            voice=settings.sarvam_tts_voice,
            language=settings.sarvam_stt_language,
        ),
    )


def create_vad_analyzer():
    """Create Silero VAD analyzer for turn detection and barge-in."""
    from pipecat.audio.vad.silero import SileroVADAnalyzer
    from pipecat.audio.vad.vad_analyzer import VADParams

    return SileroVADAnalyzer(params=VADParams(stop_secs=0.7, min_volume=0.5))
