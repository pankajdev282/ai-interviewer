"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

# Look for .env in ai-interviewer/ root first, then backend/
_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
_LOCAL_ENV = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(_ROOT_ENV), str(_LOCAL_ENV)],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Database
    database_url: str = "postgresql+psycopg://interviewer:interviewer@localhost:5432/interviewer"
    langgraph_database_url: str = ""

    # Security & CORS
    app_secret: str = "change-me"
    frontend_origin: str = "http://localhost:5173"
    google_client_id: str = ""
    auth_token_ttl_seconds: int = 60 * 60 * 24 * 7  # 7 days

    # Speech (Sarvam AI or Deepgram)
    voice_provider: str = "sarvam"  # "sarvam" | "deepgram"
    sarvam_api_key: str = ""
    sarvam_stt_model: str = "saaras:v3"
    sarvam_stt_language: str = "en-IN"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_voice: str = "priya"
    deepgram_api_key: str = ""
    stt_model: str = "nova-3"
    stt_language: str = "en-IN"
    tts_voice: str = "aura-2-thalia-en"

    # LLMs (provider:model syntax used by langchain init_chat_model)
    llm_fast_model: str = ""
    llm_strong_model: str = ""
    llm_fallback_model: str = ""
    llm_model: str = ""  # Legacy fallback if someone sets LLM_MODEL only
    openai_api_key: str = ""
    openai_api_key_fallback: str = ""
    anthropic_api_key: str = ""
    anthropic_api_key_fallback: str = ""
    google_api_key: str = ""
    google_api_key_fallback: str = ""
    groq_api_key: str = ""
    groq_api_key_fallback: str = ""

    # LangSmith
    langsmith_tracing: bool = False
    langsmith_api_key: str = ""
    langsmith_project: str = "ai-interviewer"

    # WebRTC STUN / TURN
    ice_servers: str = "stun:stun.l.google.com:19302"
    turn_url: str = ""
    turn_username: str = ""
    turn_password: str = ""

    # Interview limits
    interview_target_minutes: int = 7
    interview_soft_wrap_minutes: int = 6
    interview_max_minutes: int = 7
    max_concurrent_sessions: int = 5
    session_retention_days: int = 30
    rtc_ticket_ttl_seconds: int = 120
    reconnect_grace_seconds: int = 90
    llm_turn_timeout_seconds: float = 12.0
    max_upload_bytes: int = 5 * 1024 * 1024

    # Rate limiting (session creation per IP per window)
    create_rate_limit_max: int = 10
    create_rate_limit_window_seconds: int = 600

    @property
    def effective_fast_model(self) -> str:
        return self.llm_fast_model or self.llm_model or self.llm_strong_model

    @property
    def effective_strong_model(self) -> str:
        return self.llm_strong_model or self.llm_model or self.llm_fast_model

    @property
    def psycopg_database_url(self) -> str:
        """Plain postgresql:// DSN suitable for psycopg_pool.AsyncConnectionPool."""
        if self.langgraph_database_url:
            return self.langgraph_database_url
        url = self.database_url
        for prefix in ("postgresql+psycopg://", "postgresql+asyncpg://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql://" + url[len(prefix):]
        return url

    @property
    def is_postgres(self) -> bool:
        return self.database_url.startswith(("postgresql", "postgres"))

    @property
    def allowed_origins(self) -> List[str]:
        origins = [o.strip() for o in self.frontend_origin.split(",") if o.strip()]
        return origins or ["http://localhost:5173"]

    @property
    def ice_server_list(self) -> List[dict]:
        servers: List[dict] = []
        for entry in self.ice_servers.split(","):
            url = entry.strip()
            if url:
                servers.append({"urls": url})
        if self.turn_url:
            turn: dict = {"urls": self.turn_url}
            if self.turn_username:
                turn["username"] = self.turn_username
            if self.turn_password:
                turn["credential"] = self.turn_password
            servers.append(turn)
        return servers

    @property
    def voice_configured(self) -> bool:
        return bool(self.deepgram_api_key.strip() and self.sarvam_api_key.strip())

    @property
    def llm_configured(self) -> bool:
        return bool(self.effective_fast_model.strip() and self.effective_strong_model.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
