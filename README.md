# Stride

Running and walking companionship with ElevenLabs transcription and speech,
short conversational replies, and device-local activity history.

## Development split

- **Backend here:** `artifacts/api-server`, server integration helpers, tests, and documentation.
- **Frontend in Replit:** `artifacts/stride`. Its existing design and files are preserved.
- **Shared contract:** `lib/api-spec/openapi.yaml`; existing voice requests remain compatible, with optional metrics and language fields.
- **Offline-capable metrics:** `lib/activity-core`, reusable on the phone without network access.

The original Replit Git history is retained. The repository also contains the
original mobile app so a checkout remains a complete project. Do not replace
frontend work in Replit with an older ZIP export.

## Runner metrics and international coaching

`POST /api/activity/analyze` calculates filtered distance, average/recent
speed and pace, active/paused time, kilometer/mile splits, and distance/time goal
progress. It needs no provider keys and stores no tracks. GPS quality and stale
fixes are explicit; unknown measurements are null.

Voice requests accept optional `units`, `locale`, and `activity`. Metrics are
calculated in code before coaching, with only aggregate facts sent to the text
model. `GET /api/companion/capabilities` reports known language coverage for the
configured ElevenLabs model; Flash v2.5 has 32 known language codes. The voice
and model defaults have not changed, and spoken language quality needs live tests.

See [the runner metrics handoff](docs/runner-metrics-handoff.md) for Replit
integration, offline use, pause semantics, filter thresholds, and limits.
The mobile screens have not yet been wired to these new capabilities.

## Run the backend locally

Use Node.js 24 and pnpm 10.26.1 (the version pinned in `package.json`). From the
repository root:

```sh
pnpm --filter workspace --filter @workspace/api-server... install --frozen-lockfile
```

Copy `artifacts/api-server/.env.example` to `artifacts/api-server/.env` and edit
that local file. In PowerShell:

```powershell
Copy-Item artifacts/api-server/.env.example artifacts/api-server/.env
```

On macOS/Linux, use `cp` instead of `Copy-Item`. Then:

```sh
pnpm run dev:backend
```

The backend builds and listens at `http://127.0.0.1:3001` by default. Check
`GET /api/healthz`, which returns `{"status":"ok"}` even without provider keys.
This endpoint verifies the HTTP service, not provider credentials. Voice requests
return a clear 503 until both voice and text providers are configured. Restart
the backend after source or environment changes; this command is not a watcher.

No database is needed by the current Stride endpoints: history and preferences
remain on the phone. The exported workspace still includes unused DB helpers.

## Provider configuration and costs

All credentials belong in the backend environment, never in an `EXPO_PUBLIC_*`
variable, frontend bundle, screenshot, commit, or chat message.

| Variable | Purpose |
| --- | --- |
| `ELEVENLABS_API_KEY` | Direct ElevenLabs access outside Replit; speech-to-text and text-to-speech permissions are required |
| `ELEVENLABS_VOICE_ID` | Defaults to the original Rachel stock voice; no voice-list permission is required |
| `ELEVENLABS_TTS_MODEL` | Defaults to the original `eleven_flash_v2_5` |
| `ELEVENLABS_STT_MODEL` | Defaults to the original `scribe_v2` |
| `OPENAI_API_KEY` | External text-model credentials; text only, never audio |
| `OPENAI_MODEL` | Defaults to the existing `gpt-5.4-mini`; availability depends on your account/provider |
| `OPENAI_BASE_URL` | Optional Chat Completions-compatible endpoint; omitted uses the OpenAI SDK default |
| `CORS_ORIGINS` | Comma-separated exact browser origins allowed to read responses |
| `HOST`, `PORT` | Listening address and port; local defaults are `127.0.0.1:3001` |
| `TRUST_PROXY_HOPS` | Optional positive integer for a known reverse proxy topology; do not set blindly |

A recorded conversation uses ElevenLabs transcription, a text-model request,
and ElevenLabs synthesis. Typed messages and scheduled coaching use the text
model and synthesis. These calls consume provider credits and may incur charges
under your accounts; an external OpenAI key uses API billing, independently of
ChatGPT subscriptions. Configure provider usage limits before live testing.
The automated tests use simulated provider responses and spend no API credits.

Inside Replit, omit external keys to retain its managed services:
`REPL_ID` enables the ElevenLabs connector, while
`AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` configure
the managed text client. Explicit external keys take precedence for their own
provider. An external text key never inherits Replit's text endpoint.
Do not copy Replit-managed session credentials to your computer.

References: [ElevenLabs API keys](https://elevenlabs.io/docs/help-center/technical/how-do-i-authorize-myself-using-an-api-key)
and [OpenAI JavaScript SDK](https://developers.openai.com/api/reference/typescript).

## Connect the Replit frontend

See [the frontend handoff](docs/replit-frontend-handoff.md). The backend is not
deployed by this change. A Replit browser preview needs a reachable HTTPS backend
URL; a localhost URL is not a public backend address. Native phones must also be
able to reach the backend. Do not publish the unauthenticated API as a production
service: its existing per-IP limits are local to one process and are not access
control. CORS is a browser response policy, not authentication.

## Checks

```sh
pnpm test
pnpm run typecheck:backend
pnpm run build:backend
```

The 41 tests cover metric calculations and real local HTTP requests with mocked
provider transports: GPS filtering, pauses, splits, goals, units, localization,
audio and typed conversations, credential selection, invalid input, provider
failures, silence, CORS, size limits, concurrency, and timeouts. HTTP tests need
loopback access but no provider keys or external network.

The original `pnpm run typecheck` and `pnpm run build` cover the entire workspace,
including the Replit frontend. Full mobile exports require its frontend
dependencies and Replit build environment. The backend-only install above is
deliberately smaller. No Expo/React Native version upgrades are included; the
package release-age policy remains enabled.

## Verification limits

- Local backend verification: 20 metric tests and 21 HTTP/provider tests passed,
  backend TypeScript/build passed, and the compiled server passed health,
  activity analysis, and language-capability checks without provider calls.
- Shared-library TypeScript checks passed. The full-workspace build was attempted
  with the partial install and stopped at missing mockup-sandbox frontend packages
  (including Radix UI and lucide-react). Finish frontend checks in Replit.
- Backend tests do not verify real microphone input, playback quality, or outdoor GPS.
- Live provider calls require your configured credentials and have not been rerun locally.
- The supplied screenshot shows the home screen, not an end-to-end activity test.
- Tracking remains foreground-only and conversation remains tap-to-talk.
- Authentication, background tracking, continuous listening, cloud history,
  deployment, and App Store publication are outside this change.

Generated audio, recordings, local environment files, exports, and dependencies
are ignored by Git. `.env.example` contains configuration placeholders only.
