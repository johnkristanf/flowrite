# Flowrite Mobile (`mobile/`)

Expo SDK 58 + React Native 0.88 + React 19.3 + Expo Router (`src/app/`) + TypeScript (`strict: true`).
See the root [AGENTS.md](../AGENTS.md) for product invariants and client-server boundaries.

## Commands

Run from `mobile/`:

- Install dependencies: `npm install`
- Start dev server: `npm start` (or `npm run android`, `npm run ios`, `npm run web`)
- Lint: `npm run lint` (`expo lint`)
- Typecheck: `npx tsc --noEmit`

## Platform Targets

- **iOS and Android are primary** (mobile-first voice capture and native share sheets).
- **Web must keep compiling**: use platform-specific files (`.web.tsx`) or `Platform.OS === 'web'` guards when native audio, filesystem, or sharing APIs are unavailable on web.

## Standard Mobile Stack

> Note: `mobile/` currently starts from the Expo Router template; adopt and install these standard libraries as features are built rather than introducing competing alternatives.

- **Routing**: `expo-router` file-based routing under `src/app/` with `experiments.typedRoutes` enabled—always use typed routes and path aliases (`@/*` -> `./src/*`, `@/assets/*` -> `./assets/*`).
- **Styling**: **NativeWind / Tailwind** (with `src/global.css` and theme tokens in `src/constants/theme.ts`), using Flowrite's `blue-500` (`#3B82F6`) primary accent and `white` (`#FFFFFF`) surface palette. Avoid adding a second component/CSS-in-JS framework.
- **Client UI State**: **Zustand** for ephemeral editor state, recording controls, and persistent local/offline recording upload queue.
- **Server State & API**: **TanStack Query** over a single typed HTTP client targeting FastAPI `/api/v1/*` with `Authorization: Bearer <supabase_jwt>`.
- **Auth**: Supabase Auth (Google sign-in) on client; store sessions securely and pass the access token to the server.
- **Audio & Sharing**: Record locally (e.g., `expo-audio`), persist metadata/URI locally until upload succeeds, and use native OS sharing (`Share` / `expo-sharing`) for social platform export.

## Coding & UX Rules

- **React Compiler is enabled** (`experiments.reactCompiler: true` in `app.json`): keep render functions pure, follow Rules of React strictly, and avoid mutating refs/props during render.
- **Strict TypeScript**: no `any`, no `@ts-ignore`; model API payloads from `server/schemas/` explicitly.
- **Opt-in AI UX**: Never force AI rewriting after transcription. Users must be able to view `original_transcript` read-only, edit `content` and structure freely, and trigger or undo AI refinement explicitly.
- **Offline resilience**: Never discard a finished recording if upload or transcription fails—retain local audio and surface a retry action.

## Verification

Before completing mobile work:

- Run `npm run lint` and `npx tsc --noEmit` with zero errors.
- Once Jest / React Native Testing Library is configured, add/run unit tests for stores, API mappers, and critical recording/draft flows.
