"""CRUD endpoints for storing and reusing resumes (PII-redacted text) and job descriptions."""

from __future__ import annotations

import asyncio
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db.models import SavedJD, SavedResume, User, utcnow
from ..db.session import get_db
from ..documents.parser import extract_resume_text, validate_jd_text
from .deps import require_current_user

router = APIRouter(prefix="/api/library", tags=["library"])


class SaveJDRequest(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    company: Optional[str] = Field(default=None, max_length=120)
    text: str = Field(min_length=100, max_length=10000)


def _serialize_resume(item: SavedResume) -> dict:
    snippet = " ".join(item.content_text.split())[:180]
    return {
        "id": item.id,
        "label": item.label,
        "filename": item.filename,
        "char_count": item.char_count,
        "preview": snippet,
        "created_at": item.created_at.isoformat(),
    }


def _serialize_jd(item: SavedJD) -> dict:
    snippet = " ".join(item.content_text.split())[:200]
    return {
        "id": item.id,
        "title": item.title,
        "company": item.company or "",
        "content_text": item.content_text,
        "char_count": item.char_count,
        "preview": snippet,
        "created_at": item.created_at.isoformat(),
    }


@router.get("/resumes")
async def list_saved_resumes(
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(SavedResume)
        .where(SavedResume.user_id == current_user.id)
        .order_by(SavedResume.created_at.desc())
    )
    return {"items": [_serialize_resume(r) for r in res.scalars().all()]}


@router.post("/resumes", status_code=status.HTTP_201_CREATED)
async def save_resume(
    resume: UploadFile = File(...),
    label: Optional[str] = Form(default=None),
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    data = await resume.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Resume file must be under 5 MB.",
        )
    filename = resume.filename or "resume.pdf"
    try:
        resume_text = await asyncio.to_thread(extract_resume_text, filename, data)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    clean_label = (label or "").strip() or filename.rsplit(".", 1)[0][:160]
    item = SavedResume(
        id=str(uuid.uuid4()),
        user_id=current_user.id,
        label=clean_label[:160],
        filename=filename[:255],
        content_text=resume_text,
        char_count=len(resume_text),
        created_at=utcnow(),
    )
    db.add(item)
    await db.commit()
    return _serialize_resume(item)


@router.delete("/resumes/{resume_id}")
async def delete_saved_resume(
    resume_id: str,
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(SavedResume, resume_id)
    if not item or item.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved resume not found.")
    await db.delete(item)
    await db.commit()
    return {"deleted": True, "id": resume_id}


@router.get("/jds")
async def list_saved_jds(
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(SavedJD)
        .where((SavedJD.user_id == current_user.id) | (SavedJD.user_id.is_(None)))
        .order_by(SavedJD.user_id.is_(None).desc(), SavedJD.created_at.desc())
    )
    return {"items": [_serialize_jd(j) for j in res.scalars().all()]}


@router.post("/jds", status_code=status.HTTP_201_CREATED)
async def save_jd(
    body: SaveJDRequest,
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        cleaned_jd = validate_jd_text(body.text)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    item = SavedJD(
        id=str(uuid.uuid4()),
        user_id=current_user.id,
        title=body.title.strip()[:160],
        company=(body.company or "").strip()[:120] or None,
        content_text=cleaned_jd,
        char_count=len(cleaned_jd),
        created_at=utcnow(),
    )
    db.add(item)
    await db.commit()
    return _serialize_jd(item)


@router.delete("/jds/{jd_id}")
async def delete_saved_jd(
    jd_id: str,
    current_user: User = Depends(require_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(SavedJD, jd_id)
    if not item or item.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved job description not found.")
    await db.delete(item)
    await db.commit()
    return {"deleted": True, "id": jd_id}
