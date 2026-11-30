# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

Solo creators, founders, and thinkers on the go (iOS and Android primary, web kept compiling) who want to speak raw ideas aloud and quickly turn them into clean, editable written text before polishing or sharing.

## Product Purpose

Flowrite is a voice-first writing application that turns spoken thoughts into structured, editable written drafts. Success means capturing a thought with near-zero friction, getting accurate written text back reliably, and letting the user shape or share their words without losing their authentic voice.

## Positioning

Unlike generic voice memo recorders (which trap thoughts in audio files) or auto-rewriting AI wrappers (which overwrite the user's voice), Flowrite captures spoken thoughts straight into editable written text while keeping the raw transcript immutable and AI refinement strictly opt-in.

## Operating Context

- **Primary flow**: Capture audio on mobile -> upload to FastAPI backend -> store audio (Supabase Storage) and transcribe (Deepgram Nova REST `/v1/listen`) -> present editable written text output with optional draft creation/AI refinement and native social sharing.
- **Environments**: On-the-go mobile use across varying network conditions; recordings must survive network failures locally with retry before upload.
- **Backend boundary**: FastAPI + PostgreSQL (SQLAlchemy 2 / Alembic) + Supabase Auth/Storage + Deepgram + OpenAI; mobile communicates only via Bearer JWT to FastAPI `/api/v1/*`.

## Capabilities and Constraints

- **First core slice**: Voice input and written text output (local audio recording, upload/retry, server-side Deepgram transcription, and immediate written text display/editing).
- **Opt-in AI**: Raw transcript (`original_transcript`) is preserved immutably; AI construction runs only when explicitly triggered by the user.
- **Platform parity**: Native iOS and Android adaptive experience; Expo web output remains compilable with safe platform fallbacks.
- **No fabricated claims or unconfigured features**: Only implement and surface capabilities backed by working client/server flows.

## Brand Commitments

- **Name**: Flowrite
- **Theme**: Primary accent `blue-500` (`#3B82F6`) paired with a `white` (`#FFFFFF`) surface palette.
- **Voice**: Clear, calm, practical, creator-focused; never overwrites or fabricates user opinions.

## Product Principles

1. **Voice capture first**: One tap to start speaking; zero clutter between intent and recording.
2. **Preserve the user's words**: Raw spoken transcripts are never silently discarded or rewritten.
3. **Resilient by default**: Local recording persists across upload or network errors with clear retry recovery.
4. **Opt-in intelligence**: Structure and AI refinement assist the writer on demand rather than taking over.
