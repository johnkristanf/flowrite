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
├── constants/            # Domain constants (auth, LinkedIn, transcription)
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
| `POST` | `/api/v1/linkedin/connect` | Start per-user LinkedIn OAuth |
| `GET` | `/api/v1/linkedin/callback` | Complete LinkedIn OAuth |
| `GET` | `/api/v1/linkedin/status` | Check LinkedIn connection |
| `POST` | `/api/v1/publish/linkedin` | Publish a text post |

## LinkedIn setup

Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`, or `SUPABASE_PUBLISHABLE_KEY` `sb_publishable_...`) for access-token verification.
Configure LinkedIn OAuth with the `openid`, `profile`, and `w_member_social` scopes.
Register `LINKEDIN_REDIRECT_URI` exactly in the LinkedIn Developer Portal.
Enable Google in Supabase Auth and allow the mobile redirect URI `flowrite:///`.
Generate `LINKEDIN_TOKEN_ENCRYPTION_KEY` with:

```bash
uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set `LINKEDIN_APP_REDIRECT_URI` to the app's registered `flowrite://` scheme.
Apply the migration with `uv run alembic upgrade head`.
The mobile app needs `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to sign in with Google.
