# Flowrite Server (`server/`)

FastAPI + Python >=3.12 + `uv` + SQLAlchemy 2 + Alembic + psycopg3 + Pydantic v2.
See the root [AGENTS.md](../AGENTS.md) for product invariants and client-server boundaries.

## Commands

Run from `server/`:

- Sync dependencies: `uv sync`
- Run dev server: `uv run python main.py` or `uv run uvicorn main:app --reload`
- Run tests: `uv run pytest`
- Apply migrations: `uv run alembic upgrade head`
- Create migration: `uv run alembic revision --autogenerate -m "<message>"`
- Local DB reset: `uv run migrate-fresh` (supports `--seed` and `--force-drop`)

## Auth & Security

- **Bearer JWT required**: Protect all user-scoped routes (`/api/v1/recordings/*`, `/api/v1/drafts/*`, `/api/v1/auth/me/*`) with a `Depends(get_current_user)` dependency backed by `core/security.py` (`decode_supabase_token` / `get_uid_from_token`) and `services/supabase.py` (`verify_supabase_user` fallback).
- **Ownership scoping**: Always derive `user_id` from the verified token and filter every query, update, delete, and storage path by `user_id`. Never trust client-supplied `user_id` values (align existing `routers/auth.py` stubs when hardening auth).
- **Secrets**: Read config only through `settings` (`core/config.py`). Never log or return `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, `DEEPGRAM_API_KEY`, or `OPENAI_API_KEY`.

## Architecture & Service Rules

- **Thin routers**: `routers/` only handles request parsing (`schemas/`), auth (`Depends`), DB session injection (`get_db`), and HTTP status mapping. Keep business logic and external API calls in `services/`.
- **Service boundaries**:
  - `services/storage.py` (`StorageService`): Supabase Storage uploads (also note `main.py` mounts `/uploads` for local dev).
  - `services/transcription.py` (`TranscriptionService`): Deepgram Nova REST (`POST https://api.deepgram.com/v1/listen`, e.g., `model=nova-3`); omit `encoding` for containerized audio formats.
  - `services/construction.py` (`ConstructionService`): OpenAI refinement using `settings.OPENAI_MODEL` (currently `gpt-4o` default) and templates loaded from `prompts/`.
- **Prompts in `prompts/`**: Keep system/user prompts in `prompts/construction_system.md` and `prompts/construction_user.md`—never hardcode prompt text inside Python modules.
- **Draft immutability**: Never overwrite `Draft.original_transcript` during updates or AI refinement; AI output writes to `Draft.content` only when explicitly requested.
- **Note on current state**: `routers/recordings.py`, `routers/drafts.py`, and `services/{storage,transcription,construction}.py` are currently TODO stubs—implement them behind these contracts.

## Database & Migrations

- **PgBouncer-safe sessions**: `db/session.py` configures `prepare_threshold=0` and pooling for Supabase transaction mode; always obtain sessions via `get_db()`.
- **Models**: Inherit `Base, TimestampMixin` (`db/base.py`) and register new models in `models/__init__.py` and `alembic/env.py` so autogenerate detects them.
- **Alembic is mandatory**: Every schema change requires a checked-in Alembic revision verified with both `upgrade head` and `downgrade`. Do not rely on `Base.metadata.create_all` in `main.py` as a substitute for migrations.

## Verification

Before completing backend work:

- Add `pytest` / `pytest-asyncio` tests covering new routes and services, mocking Deepgram, OpenAI, and Supabase HTTP/SDK calls (never hit live paid APIs in tests).
- Run `uv run pytest` and confirm all tests pass.
- If models changed, verify `uv run alembic upgrade head` cleanly applies the new migration.
