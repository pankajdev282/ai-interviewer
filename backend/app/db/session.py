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
from .models import Base, SavedJD, utcnow

PRESET_JDS = [
    {
        "id": "preset-python-dev",
        "title": "Python Developer",
        "company": "Preset Role",
        "content_text": (
            "Role: Python Developer\n\n"
            "Responsibilities:\n"
            "- Design, build, and maintain scalable backend services and REST APIs using Python (FastAPI, Django, or Flask).\n"
            "- Write clean, testable, well-documented code with strong attention to performance and reliability.\n"
            "- Work with relational databases (PostgreSQL), SQLAlchemy/ORMs, migrations, and query optimization.\n"
            "- Integrate third-party APIs, background task queues, and asynchronous workflows (asyncio).\n"
            "- Collaborate on code reviews, debugging, automated testing (pytest), and CI/CD deployments.\n\n"
            "Required Skills:\n"
            "- Strong proficiency in Python 3, data structures, OOP, and async programming.\n"
            "- Experience with FastAPI/Django, RESTful API design, authentication, and PostgreSQL.\n"
            "- Familiarity with Docker, Git, unit/integration testing, and production troubleshooting."
        ),
    },
    {
        "id": "preset-mern-dev",
        "title": "MERN Stack Developer",
        "company": "Preset Role",
        "content_text": (
            "Role: MERN Stack Developer\n\n"
            "Responsibilities:\n"
            "- Develop full-stack web applications using MongoDB, Express.js, React, and Node.js.\n"
            "- Build responsive, reusable React components with modern hooks, TypeScript/JavaScript, and state management.\n"
            "- Design and secure RESTful APIs in Node.js/Express with proper validation, error handling, and auth (JWT/OAuth).\n"
            "- Model schemas, indexes, and aggregation pipelines in MongoDB for fast read/write performance.\n"
            "- Optimize frontend rendering, API latency, and end-to-end deployment pipelines.\n\n"
            "Required Skills:\n"
            "- Proficiency in JavaScript/TypeScript, React, Node.js, Express.js, and MongoDB.\n"
            "- Understanding of asynchronous programming, REST APIs, CORS, authentication, and browser fundamentals.\n"
            "- Experience with Git, testing tools, and responsive CSS (Tailwind/CSS Modules)."
        ),
    },
    {
        "id": "preset-java-dev",
        "title": "Java Developer",
        "company": "Preset Role",
        "content_text": (
            "Role: Java Developer\n\n"
            "Responsibilities:\n"
            "- Build and maintain enterprise-grade microservices and backend APIs using Java and Spring Boot.\n"
            "- Implement clean object-oriented architectures, design patterns, and RESTful integrations.\n"
            "- Work with relational databases (PostgreSQL/MySQL), JPA/Hibernate, transactions, and query tuning.\n"
            "- Ensure code quality through JUnit/Mockito testing, logging, exception handling, and performance profiling.\n"
            "- Participate in system design, concurrency troubleshooting, and containerized deployments.\n\n"
            "Required Skills:\n"
            "- Strong core Java (collections, streams, generics, multithreading, JVM memory basics).\n"
            "- Hands-on experience with Spring Boot, Spring Data JPA, REST APIs, and SQL.\n"
            "- Familiarity with Maven/Gradle, Git, Docker, and microservices concepts."
        ),
    },
    {
        "id": "preset-aiml-dev",
        "title": "AI / ML Developer",
        "company": "Preset Role",
        "content_text": (
            "Role: AI / ML Developer\n\n"
            "Responsibilities:\n"
            "- Design, train, evaluate, and deploy machine learning and generative AI / LLM-based applications.\n"
            "- Build data preprocessing, feature engineering, embedding, and RAG (Retrieval-Augmented Generation) pipelines.\n"
            "- Integrate LLM APIs, prompt engineering, tool calling, structured outputs, and evaluation harnesses.\n"
            "- Monitor model accuracy, latency, hallucinations, and cost in production environments.\n"
            "- Collaborate with backend engineers to expose ML workflows as scalable APIs.\n\n"
            "Required Skills:\n"
            "- Strong Python skills with NumPy, pandas, scikit-learn, and PyTorch or TensorFlow.\n"
            "- Practical knowledge of ML fundamentals, overfitting/regularization, evaluation metrics, and cross-validation.\n"
            "- Experience with LLMs, vector databases, LangChain/LangGraph, or NLP pipelines."
        ),
    },
]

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

    # Seed global predefined role JDs (user_id=None) idempotently
    factory = get_session_factory()
    async with factory() as session:
        for preset in PRESET_JDS:
            existing = await session.get(SavedJD, preset["id"])
            if not existing:
                session.add(
                    SavedJD(
                        id=preset["id"],
                        user_id=None,
                        title=preset["title"],
                        company=preset["company"],
                        content_text=preset["content_text"],
                        char_count=len(preset["content_text"]),
                        created_at=utcnow(),
                    )
                )
        await session.commit()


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
