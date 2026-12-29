"""FastAPI application entrypoint."""

from __future__ import annotations

import asyncio
import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.auth import router as auth_router
from .api.library import router as library_router
from .api.reports import router as reports_router
from .api.rtc import close_webrtc_handler, router as rtc_router
from .api.sessions import router as sessions_router
from .config import get_settings
from .db.session import check_db_health, close_db, init_checkpointer, init_db
from .graph.build import graphs
from .graph.llm import configure_langsmith_env
from .voice.pipeline import is_voice_runtime_available

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    configure_langsmith_env()

    try:
        await init_db()
    except Exception as exc:
        logger.warning("Database initialization warning (ensure PostgreSQL is running): %s", exc)

    checkpointer = await init_checkpointer()
    graphs.init(checkpointer=checkpointer)
    logger.info(
        "AI Interviewer backend started | llm_configured=%s | voice_configured=%s | pipecat=%s",
        settings.llm_configured,
        settings.voice_configured,
        is_voice_runtime_available(),
    )
    yield
    await close_webrtc_handler()
    await close_db()


settings = get_settings()
app = FastAPI(title="AI Interviewer API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Session-Token", "Authorization"],
)

app.include_router(auth_router)
app.include_router(library_router)
app.include_router(sessions_router)
app.include_router(reports_router)
app.include_router(rtc_router)


@app.get("/api/health")
async def health():
    db_ok = await check_db_health()
    cfg = get_settings()
    return {
        "status": "ok" if db_ok else "degraded",
        "database": "connected" if db_ok else "unreachable",
        "llm_configured": cfg.llm_configured,
        "voice_configured": cfg.voice_configured,
        "voice_runtime": is_voice_runtime_available(),
        "langsmith_tracing": cfg.langsmith_tracing and bool(cfg.langsmith_api_key),
    }
