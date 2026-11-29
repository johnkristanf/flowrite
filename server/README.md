# Flowrite Server

FastAPI backend for Flowrite — a voice-first writing app that transforms spoken thoughts into polished, editable, and shareable content.

## Stack

- **FastAPI** — API framework
- **SQLAlchemy 2** — ORM
- **Alembic** — database migrations
- **psycopg3** — PostgreSQL driver
- **Supabase** — auth & storage
- **Deepgram** — speech-to-text transcription
- **OpenAI** — AI content construction

## Setup

```bash
# Install dependencies
uv sync

# Copy env
cp .env.example .env
# Fill in your secrets in .env

# Run migrations
uv run alembic upgrade head

# Start dev server
uv run python main.py
# or
uvicorn main:app --reload
```

## Fresh Migration

```bash
uv run migrate-fresh
uv run migrate-fresh --seed
```

## Project Structure

```
server/
├── main.py               # FastAPI app entrypoint
├── alembic.ini           # Alembic configuration
├── pyproject.toml        # Project dependencies
├── .env.example          # Environment variable template
├── alembic/              # Database migrations
│   └── versions/
├── core/                 # App configuration & utilities
│   ├── config.py         # Settings (pydantic-settings)
│   ├── security.py       # JWT / Supabase token verification
│   └── logging.py        # Logging setup
├── db/                   # Database layer
│   ├── base.py           # DeclarativeBase + TimestampMixin
│   ├── session.py        # Engine & session factory
│   ├── utils.py          # DB URL normalization
│   └── migrate_fresh.py  # Fresh migration utility
├── models/               # SQLAlchemy ORM models
│   ├── user.py
│   ├── recording.py
│   └── draft.py
├── schemas/              # Pydantic request/response schemas
│   ├── auth.py
│   ├── recording.py
│   └── draft.py
├── routers/              # FastAPI route handlers
│   ├── auth.py
│   ├── recordings.py
│   └── drafts.py
├── services/             # Business logic & external integrations
│   ├── supabase.py       # Supabase Auth verification
│   ├── transcription.py  # Deepgram STT
│   ├── construction.py   # AI content construction
│   └── storage.py        # Supabase Storage uploads
└── prompts/              # AI system & user prompt templates
    ├── construction_system.md
    └── construction_user.md
```

## API

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Health check |
| `POST` | `/api/v1/auth/google` | Google sign-in via Supabase |
| `GET` | `/api/v1/auth/me/{user_id}` | Get user profile |
| `GET` | `/api/v1/recordings` | List recordings |
| `POST` | `/api/v1/recordings` | Upload & transcribe recording |
| `GET` | `/api/v1/drafts` | List drafts |
| `POST` | `/api/v1/drafts` | Create draft from transcript |
| `PATCH` | `/api/v1/drafts/{id}` | Update draft |
| `DELETE` | `/api/v1/drafts/{id}` | Delete draft |
