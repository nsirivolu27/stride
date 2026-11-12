# Stride

A mobile running and walking companion with ElevenLabs speech, conversational coaching, foreground GPS, and device-local activity history.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server through its managed workflow
- `pnpm --filter @workspace/stride run dev` — mobile preview; use the managed workflow so its environment is injected
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/stride` — Expo mobile app, device permissions, activity tracking and local persistence
- `artifacts/api-server/src/routes/companion.ts` — ElevenLabs transcription and speech with AI-composed conversational replies
- `lib/api-spec/openapi.yaml` — API contract; regenerate clients after changes

## Architecture decisions

- ElevenLabs is required for all user-facing speech and transcription; do not replace it with OpenAI audio.
- History and preferences stay on-device. The shared API handles external AI requests, not activity storage.
- The initial app deliberately supports foreground GPS and tap-to-talk, not background tracking or continuous listening.

## Product

Choose a run or walk, select a friend/coach/mindful personality, start/pause/finish activities, talk with the companion, hear scheduled coaching, and review saved summaries.

## User preferences

The user requested both conversation and coaching and specifically chose ElevenLabs voice.

## Gotchas

- Run services via their managed workflows; ports are assigned dynamically.
- Voice requires an ElevenLabs connection with speech-to-text and text-to-speech permissions.
- Initial verification (2026-11-12): TypeScript passed; iOS, Android, and web JavaScript exports passed; the actual audio-in/audio-out API returned ElevenLabs transcription and speech. Real-device microphone, playback, and outdoor GPS have not been verified.
- Expo 58.0.23 with React Native 0.88.0 runs, but Expo recommends newer patches and safe-area 5.11.1. The package safety age check blocked the recommended patch install. Do not bypass it or treat the app as App Store-ready until compatibility and device checks pass.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
