---
version: 1
slug: "mobile-src-app-index-tsx"
primary_target: "mobile/src/app/index.tsx"
related_targets: []
---

# Surface Brief: Flowrite Voice-to-Text Studio

- **Mode**: `operate` (code-led, adaptive iOS + Android, Web compilable)
- **Target**: `mobile/src/app/index.tsx`
- **Task**: Capture spoken thoughts via device microphone, upload reliably to FastAPI (`POST /api/v1/recordings`), transcribe via Deepgram Nova REST (`/v1/listen`), and present editable written text output with copy, clear/new capture, offline retry, and compact recent-captures drawer.

## Direction contract

THESIS: Spoken thoughts land on a quiet white transcript folio where verbatim timing metadata and editable prose share one uncluttered sheet, refusing dark voice-memo waveforms and purple AI chat wrappers.

OWN-WORLD: Pure white ground (`#FFFFFF`), slate-900 ink (`#0F172A`), muted slate metadata (`#475569` / `#64748B`), soft ice tint (`#EFF6FF`), crisp 1px slate rules (`#E2E8F0` / `#CBD5E1`), and cobalt `blue-500` (`#3B82F6`) reserved exclusively for active recording state, verbatim stamp, and primary capture CTA.

STORY: A solo creator opens Flowrite on the move, taps once to record (pausing or stopping cleanly), sees immediate transcription progress or offline-safe retry, edits or copies the written output without losing the raw transcript, and revisits past captures in a compact sheet.

FIRST VIEWPORT: Top header with `Flowrite` title and `VERBATIM · MM:SS` status stamp (`#EFF6FF` pill), ruled metadata line (`Capture #NN · N words · Sync status`), full-bleed editable written text canvas (with calm empty prompt when idle), and bottom action dock holding `Copy` / `Tap to Record` (`#3B82F6`) / `Recent` (plus Pause/Stop/Retry states in place).

FORM: Transcript Folio (Candidate 1 from grounded list, `IMPECCABLE’S PICK`), `seed:25da8653f7a8d7bf`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
