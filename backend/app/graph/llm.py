"""Shared LLM initialization and prompt loading helpers."""

from __future__ import annotations

import asyncio
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any, Type, TypeVar

from pydantic import BaseModel

from ..config import get_settings

logger = logging.getLogger(__name__)
PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"
T = TypeVar("T", bound=BaseModel)

_TRANSIENT_MARKERS = (
    "503",
    "unavailable",
    "high demand",
    "deadline_exceeded",
    "504",
    "429",
    "resource_exhausted",
    "overloaded",
    "rate limit",
    "timeout",
)


def _is_transient_error(exc: Exception) -> bool:
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return True
    msg = f"{type(exc).__name__}: {exc}".lower()
    return any(marker in msg for marker in _TRANSIENT_MARKERS)


@lru_cache
def load_prompt(name: str) -> str:
    return (PROMPTS_DIR / f"{name}.txt").read_text(encoding="utf-8").strip()


def configure_langsmith_env() -> None:
    """Propagate LangSmith settings into process env so LangChain picks them up."""
    settings = get_settings()
    if settings.langsmith_tracing and settings.langsmith_api_key:
        os.environ["LANGSMITH_TRACING"] = "true"
        os.environ["LANGSMITH_API_KEY"] = settings.langsmith_api_key
        os.environ["LANGSMITH_PROJECT"] = settings.langsmith_project
    else:
        os.environ.setdefault("LANGSMITH_TRACING", "false")


def _keys_for_model(model_name: str) -> list[str]:
    settings = get_settings()
    if model_name.startswith("google_genai:"):
        keys = [settings.google_api_key, settings.google_api_key_fallback]
    elif model_name.startswith("openai:"):
        keys = [settings.openai_api_key, settings.openai_api_key_fallback]
    elif model_name.startswith("anthropic:"):
        keys = [settings.anthropic_api_key, settings.anthropic_api_key_fallback]
    elif model_name.startswith("groq:"):
        keys = [settings.groq_api_key, settings.groq_api_key_fallback]
    else:
        return [""]
    cleaned: list[str] = []
    for k in keys:
        k = (k or "").strip()
        if k and k not in cleaned:
            cleaned.append(k)
    return cleaned or [""]


@lru_cache
def _get_structured_model(
    model_name: str, schema: Type[BaseModel], timeout: float, api_key: str = ""
) -> Any:
    from langchain.chat_models import init_chat_model

    configure_langsmith_env()
    # Ensure provider API keys from pydantic-settings are available to provider SDKs
    settings = get_settings()
    if settings.openai_api_key and not os.environ.get("OPENAI_API_KEY"):
        os.environ["OPENAI_API_KEY"] = settings.openai_api_key
    if settings.anthropic_api_key and not os.environ.get("ANTHROPIC_API_KEY"):
        os.environ["ANTHROPIC_API_KEY"] = settings.anthropic_api_key
    if settings.google_api_key and not os.environ.get("GOOGLE_API_KEY"):
        os.environ["GOOGLE_API_KEY"] = settings.google_api_key
    if settings.groq_api_key and not os.environ.get("GROQ_API_KEY"):
        os.environ["GROQ_API_KEY"] = settings.groq_api_key

    # Gemini API rejects manually set deadlines below 10s with 400 INVALID_ARGUMENT
    sdk_timeout = max(timeout, 12.0) if model_name.startswith("google_genai:") else timeout
    kwargs: dict[str, Any] = {"timeout": sdk_timeout, "max_retries": 1}
    if api_key:
        kwargs["api_key"] = api_key
    model = init_chat_model(model_name, **kwargs)
    return model.with_structured_output(schema)


def _candidate_models(tier: str) -> list[str]:
    settings = get_settings()
    primary = settings.effective_fast_model if tier == "fast" else settings.effective_strong_model
    other = settings.effective_strong_model if tier == "fast" else settings.effective_fast_model
    candidates: list[str] = []
    for m in (primary, settings.llm_fallback_model, other):
        m = (m or "").strip()
        if m and m not in candidates:
            candidates.append(m)
    return candidates


async def invoke_structured(
    schema: Type[T],
    system_prompt: str,
    human_prompt: str,
    *,
    tier: str = "fast",
    timeout: float | None = None,
    tags: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> T:
    """Run a structured LLM call with timeout, retry, fallback model, and LangSmith metadata."""
    settings = get_settings()
    candidates = _candidate_models(tier)
    if not candidates:
        raise RuntimeError(
            "LLM model is not configured. Set LLM_FAST_MODEL, LLM_STRONG_MODEL, and the provider API key in .env."
        )
    effective_timeout = timeout or (settings.llm_turn_timeout_seconds if tier == "fast" else 60.0)
    config: dict[str, Any] = {}
    if tags:
        config["tags"] = tags
    if metadata:
        config["metadata"] = metadata

    last_exc: Exception | None = None
    for idx, model_name in enumerate(candidates):
        api_keys = _keys_for_model(model_name)
        for key_idx, api_key in enumerate(api_keys):
            runnable = _get_structured_model(model_name, schema, effective_timeout, api_key)
            attempts = 2 if (idx == 0 and key_idx == 0) else 1
            for attempt in range(attempts):
                try:
                    return await asyncio.wait_for(
                        runnable.ainvoke([("system", system_prompt), ("human", human_prompt)], config=config),
                        timeout=effective_timeout + 2.0,
                    )
                except Exception as exc:
                    last_exc = exc
                    if not _is_transient_error(exc):
                        raise
                    logger.warning(
                        "Transient LLM error on %s (key #%d, attempt %d/%d): %s: %s",
                        model_name,
                        key_idx + 1,
                        attempt + 1,
                        attempts,
                        type(exc).__name__,
                        str(exc)[:180],
                    )
                    if attempt + 1 < attempts:
                        await asyncio.sleep(1.0)
            if key_idx + 1 < len(api_keys):
                logger.info(
                    "Switching to fallback API key (#%d) for %s after transient error.",
                    key_idx + 2,
                    model_name,
                )
        if idx + 1 < len(candidates):
            logger.info("Falling back to %s after transient error on %s", candidates[idx + 1], model_name)

    assert last_exc is not None
    raise last_exc
