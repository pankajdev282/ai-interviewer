"""Async SQLAlchemy engine, session factory, and LangGraph checkpoint pool."""

from __future__ import annotations

import logging
from collections.abc import AsyncGenerator
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from ..config import get_settings
from .models import Base

logger = logging.getLogger(__name__)

_engine: Optional[AsyncEngine] = None
_session_factory: Optional[async_sessionmaker[AsyncSession]] = None
_checkpoint_pool: Any = None
_checkpointer: Any = None


def get_engine() -> AsyncEngine:
    global _engine
    if _engine is None:
        settings = get_settings()
        kwargs: dict[str, Any] = {"pool_pre_ping": True}
        if settings.is_postgres:
            kwargs["pool_size"] = 10
            kwargs["max_overflow"] = 20
        _engine = create_async_engine(settings.database_url, **kwargs)
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    global _session_factory
    if _session_factory is None:
        _session_factory = async_sessionmaker(
            get_engine(),
            expire_on_commit=False,
            class_=AsyncSession,
        )
    return _session_factory


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    factory = get_session_factory()
    async with factory() as session:
        yield session


async def init_db() -> None:
    """Ensure tables exist and apply lightweight additive column checks."""
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if get_settings().is_postgres:
            await conn.execute(
                text(
                    "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "
                    "tab_switches JSON NOT NULL DEFAULT '[]'::json"
                )
            )


async def check_db_health() -> bool:
    try:
        engine = get_engine()
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.warning("Database health check failed: %s", exc)
        return False


async def init_checkpointer() -> Any:
    """Initialize LangGraph AsyncPostgresSaver using psycopg_pool if Postgres is configured."""
    global _checkpoint_pool, _checkpointer
    settings = get_settings()
    if _checkpointer is not None:
        return _checkpointer

    if settings.is_postgres:
        try:
            from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
            from psycopg.rows import dict_row
            from psycopg_pool import AsyncConnectionPool

            pool = AsyncConnectionPool(
                conninfo=settings.psycopg_database_url,
                min_size=1,
                max_size=10,
                open=False,
                kwargs={"autocommit": True, "row_factory": dict_row},
            )
            await pool.open()
            saver = AsyncPostgresSaver(pool)
            await saver.setup()
            _checkpoint_pool = pool
            _checkpointer = saver
            logger.info("Initialized LangGraph AsyncPostgresSaver checkpointer.")
            return _checkpointer
        except Exception as exc:
            logger.warning(
                "Could not initialize AsyncPostgresSaver (%s). Falling back to InMemorySaver.",
                exc,
            )

    from langgraph.checkpoint.memory import InMemorySaver

    _checkpointer = InMemorySaver()
    return _checkpointer


def get_checkpointer() -> Any:
    return _checkpointer


async def delete_checkpoints(session_id: str) -> None:
    """Delete LangGraph checkpoint rows for a session when the user deletes their data."""
    if _checkpoint_pool is None:
        return
    try:
        async with _checkpoint_pool.connection() as conn:
            async with conn.cursor() as cur:
                for table in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
                    await cur.execute(f"DELETE FROM {table} WHERE thread_id = %s", (session_id,))
    except Exception as exc:
        logger.warning("Failed to delete checkpoints for %s: %s", session_id, exc)


async def close_db() -> None:
    global _engine, _session_factory, _checkpoint_pool, _checkpointer
    if _checkpoint_pool is not None:
        try:
            await _checkpoint_pool.close()
        except Exception:
            pass
        _checkpoint_pool = None
    _checkpointer = None
    if _engine is not None:
        await _engine.dispose()
        _engine = None
    _session_factory = None
