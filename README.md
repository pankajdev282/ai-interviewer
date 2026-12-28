# AI Interviewer

A full-stack AI technical interviewer with a React + TypeScript + Tailwind frontend, FastAPI backend, PostgreSQL (SQLAlchemy async + Alembic + LangGraph `AsyncPostgresSaver`), LangGraph interview state machines, and Pipecat WebRTC voice pipeline (Deepgram Nova-3 STT + Aura-2 TTS + Silero VAD).

## Features

- **Setup & Planning**: Upload a PDF/DOCX resume (max 5 MB, PII redacted before LLM calls), paste a job description (100–10,000 chars), confirm third-party consent, and generate a validated multi-phase interview plan.
- **Device Check**: Microphone permission check, live level meter, speaker test chime, and text-only fallback option.
- **Live Interview (Voice or Text)**:
  - Structured phases: `intro → projects → technical → scenario → candidate_questions → closing`
  - Server-side clock enforces 16 min soft wrap-up, 18 min target, and 20 min hard stop
  - Live captions, bot status (`listening`, `thinking`, `speaking`), mute, repeat question, typed-answer fallback, confirm end
  - Real-time handling: silence prompts (8 s / 20 s / 35 s), 30 s think pause, 2.5 min long-answer pause, 2+ word barge-in, reconnect banner, single-tab enforcement
- **Feedback Report**: Weighted score computed in code (Technical 35%, Problem Solving 25%, Project Depth 20%, Communication 15%, Relevance 5%), skill-wise table, strengths/improvements with verified transcript quotes, per-question sample answers, 7-day study plan, full transcript, and one-click data deletion.

## Quick Start (Docker Compose)

1. Fill in your API keys in `.env` (already created from `.env.example`):
   - `LLM_FAST_MODEL` and `LLM_STRONG_MODEL` (e.g. `openai:gpt-4.1-mini` and `openai:gpt-4.1`)
   - The matching provider key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GOOGLE_API_KEY`)
   - `DEEPGRAM_API_KEY` (required for voice mode; text mode works without it)
   - Optional: `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY`
2. Start everything:
   ```bash
   docker compose up --build
   ```
3. Open `http://localhost:5173` (frontend) and `http://localhost:8000/docs` (API).

## Local Development (Without Docker for App Servers)

Start PostgreSQL only:
```bash
docker compose up -d db
```

Backend:
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
# Optional voice dependencies:
pip install -e ".[voice]"
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Frontend:
```bash
cd frontend
npm install
npm run dev
```

## Tests

```bash
cd backend
pytest
```

## Project Layout

```
ai-interviewer/
  docker-compose.yml
  .env.example
  .env
  backend/
    pyproject.toml
    alembic.ini
    Dockerfile
    app/
      main.py, config.py, security.py
      api/          sessions.py, rtc.py, reports.py
      voice/        pipeline.py, brain_processor.py, services.py
      graph/        state.py, build.py, schemas.py, nodes/, prompts/
      documents/    parser.py
      db/           models.py, session.py, migrations/
    tests/
  frontend/
    src/
      pages/        Setup.tsx, DeviceCheck.tsx, Interview.tsx, Report.tsx
      components/   Captions.tsx, Timer.tsx, MicMeter.tsx, StatusBadge.tsx
      lib/          api.ts, voiceClient.ts
```

> **Note**: This tool provides practice feedback, not a hiring decision. Raw audio is not stored. Delete any session's data at any time from the report page or via `DELETE /api/sessions/{id}`.
