"""Resume document parsing (PDF/DOCX) and PII redaction."""

from __future__ import annotations

import io
import re

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4}\b")
URL_PROFILE_RE = re.compile(r"\b(?:linkedin\.com|github\.com)/\S+", re.IGNORECASE)
ADDRESS_HINT_RE = re.compile(
    r"(?im)^.*\b(?:address|street|road|rd\.|avenue|ave\.|lane|apt\.?|flat\s*no|pin\s*code|pincode|postal)\b.*$"
)
PIN_RE = re.compile(r"\b\d{5,6}\b(?=\s*(?:,|$|\n))")


def redact_pii(text: str) -> str:
    """Remove email, phone numbers, and obvious street address lines before LLM calls."""
    cleaned = EMAIL_RE.sub("[email]", text)
    cleaned = PHONE_RE.sub("[phone]", cleaned)
    cleaned = ADDRESS_HINT_RE.sub("[address]", cleaned)
    cleaned = PIN_RE.sub("[postal]", cleaned)
    return cleaned


def extract_resume_text(filename: str, data: bytes, max_chars: int = 15000) -> str:
    """Extract readable text from a PDF or DOCX resume and redact PII."""
    lower = (filename or "").lower()
    if lower.endswith(".pdf"):
        try:
            import pdfplumber

            with pdfplumber.open(io.BytesIO(data)) as pdf:
                text = "\n".join(page.extract_text() or "" for page in pdf.pages)
        except Exception as exc:
            raise ValueError(f"Could not parse PDF file: {exc}") from exc
    elif lower.endswith(".docx"):
        try:
            from docx import Document

            doc = Document(io.BytesIO(data))
            parts = [p.text for p in doc.paragraphs if p.text.strip()]
            for table in doc.tables:
                for row in table.rows:
                    row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                    if row_text:
                        parts.append(row_text)
            text = "\n".join(parts)
        except Exception as exc:
            raise ValueError(f"Could not parse DOCX file: {exc}") from exc
    else:
        raise ValueError("Unsupported file format. Please upload a text-based PDF or DOCX resume.")

    if len(text.strip()) < 80:
        raise ValueError(
            "No readable text was found in your resume. It may be a scanned image — please upload a text-based PDF or DOCX."
        )

    return redact_pii(text).strip()[:max_chars]


def validate_jd_text(jd: str) -> str:
    """Basic sanity check that the pasted JD looks like a real job description."""
    cleaned = (jd or "").strip()
    if len(cleaned) < 100:
        raise ValueError("Job description is too short (minimum 100 characters).")
    if len(cleaned) > 10000:
        raise ValueError("Job description is too long (maximum 10,000 characters).")
    words = [w for w in re.split(r"\s+", cleaned) if w]
    if len(words) < 15:
        raise ValueError("Please paste a complete job description (at least 15 words).")
    return cleaned
