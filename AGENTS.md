# Flowrite

Voice-first writing app: users capture spoken thoughts, turn them into written drafts, organize and edit them using their own preferred structure, or optionally refine them with AI before saving or sharing to social platforms.

Read the sub-project guide before editing inside `mobile/` ([mobile/AGENTS.md](mobile/AGENTS.md)) or `server/` ([server/AGENTS.md](server/AGENTS.md)).

## System Boundaries

- **Client (`mobile/`)**: Expo React Native app. Handles voice capture, offline-tolerant recording queue, draft organizing/editing, social sharing, and Supabase Auth (Google sign-in). Sends audio files and `Authorization: Bearer <supabase_jwt>` requests only to the FastAPI backend.
- **Backend (`server/`)**: FastAPI + PostgreSQL (SQLAlchemy 2 / Alembic) + Supabase Storage + Deepgram STT + OpenAI. Owns all database access, audio storage, transcription, and AI refinement.
- **No direct third-party AI/DB calls from mobile**: `mobile/` must never embed Deepgram, OpenAI, or Supabase service keys, nor call STT/LLM APIs or Postgres directly.

## Core Product & AI Invariants

- **Voice capture first**: Recording must be low-friction and resilient to flaky networks (persist audio locally and support retry before upload).
- **AI refinement is strictly opt-in**: Users must always be able to save, structure, and edit raw transcripts or custom-structured drafts without invoking AI.
- **Immutable source transcript**: `original_transcript` on a draft is preserved as captured and must never be overwritten by AI refinement (`content`), so users can always inspect or revert to their original words.
- **Authentic voice**: AI prompts live in `server/prompts/` and must preserve the speaker's intent, opinions, and tone without inventing facts or context.
- **Visual theme**: Primary accent is `blue-500` (`#3B82F6`) paired with a `white` (`#FFFFFF`) surface palette.

## Canonical Voice-to-Draft Flow

1. **Capture**: Mobile records audio locally and uploads it with a Bearer JWT to `POST /api/v1/recordings`.
2. **Store & Transcribe**: Server uploads audio via `StorageService` (Supabase Storage) and transcribes via `TranscriptionService` (Deepgram Nova REST `/v1/listen`). Live WebSocket streaming is deferred/optional.
3. **Draft & Refine**: User creates/edits a draft (`/api/v1/drafts`) with their chosen structure; AI construction (`ConstructionService`) runs only when explicitly requested.
4. **Save & Share**: Drafts persist with `draft | published | archived` status and share out via native platform share targets.

## Cross-Stack Contract & Verification

- **Schema parity**: Any change to `server/routers/` endpoints or `server/schemas/` Pydantic models must update the corresponding TypeScript API types and client calls in `mobile/` in the same change.
- **Environment & secrets**: Never commit `.env` files or secrets; keep `server/.env.example` updated when adding backend settings.
- **Before finishing any task**, run the relevant checks for every area touched:
  - Mobile (`mobile/`): `npm run lint` and `npx tsc --noEmit`
  - Server (`server/`): `uv run pytest` (and `uv run alembic upgrade head` when migrations change)
