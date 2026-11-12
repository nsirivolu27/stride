# Frontend handoff for Replit

Keep all frontend work in Replit. No files under `artifacts/stride` were changed
by the backend portability work. Keep the existing run/walk modes, design,
personalities, activity controls, foreground GPS, tap-to-talk, and local history.

## API address

The original `artifacts/stride/app/_layout.tsx` called:

```ts
setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
```

The Replit frontend now supports a separately hosted backend with this configuration:

```ts
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL
  || (process.env.EXPO_PUBLIC_DOMAIN ? `https://${process.env.EXPO_PUBLIC_DOMAIN}` : "");
setBaseUrl(apiBaseUrl);
```

Set `EXPO_PUBLIC_API_BASE_URL` to the backend origin, such as
`https://your-backend.example`, **without `/api`**; the generated client adds
`/api/companion/voice` itself. Restart Expo after changing public variables.
This is a public address only; never put provider keys in Expo configuration.
Leaving it unset preserves the current Replit setup.

The optional public setting is documented in `artifacts/stride/.env.example`.
No external backend URL is selected by default; the managed Replit backend remains in use.

For a web preview hosted on HTTPS, use an HTTPS backend that is reachable from
the browser. The backend is currently local; hosting or a private development
connection must be arranged separately before the preview can use it.

For native development only, with the frontend change above:

| Device | Backend origin |
| --- | --- |
| iOS simulator on the backend's Mac | `http://127.0.0.1:3001` |
| Android emulator on the backend computer | `http://10.0.2.2:3001` |
| Physical phone on the same network | `http://<computer-LAN-address>:3001` |

For LAN devices, set backend `HOST=0.0.0.0` and ensure existing firewall/network
rules permit the connection. Native platform cleartext policies can require
HTTPS even in development; prefer a reachable HTTPS URL if HTTP is blocked.
`localhost` on a phone refers to the phone, not your computer.

Set backend `CORS_ORIGINS` to the exact web preview origin (scheme, host, port),
plus any local web origins you use. Native apps normally send no Origin header.
The API has no user authentication yet. Do not add provider secrets or a shared
private API token to the frontend as a substitute for authentication.

## Existing contract

`GET /api/healthz` returns `{ "status": "ok" }` and does not call providers.

`POST /api/companion/voice` accepts JSON:

```json
{
  "mode": "walk",
  "personality": "friend",
  "elapsedSeconds": 90,
  "distanceMeters": 120,
  "prompt": "How can I keep a comfortable pace?",
  "history": [{ "role": "assistant", "content": "How are you feeling?" }]
}
```

For microphone input, supply `audio` as bare base64 (no data URL prefix) and
`format` as `m4a`, `webm`, `mp3`, or `wav`. Audio takes precedence over `prompt`.
With neither audio nor prompt, the backend generates a brief coaching check-in.

The response retains `transcript`, optional `userTranscript`, `audio` (base64
MP3), and `mimeType` (`audio/mpeg`). There is no voice-list API requirement.

Errors are JSON `{ "error": "human-readable message" }`:

- 400: invalid request or malformed JSON
- 413: HTTP body exceeds 12 MB
- 422: transcription detected no words
- 429: another request is pending for this IP, or 12 requests/minute exceeded
- 503: missing server credentials, provider failure, quota, or timeout

Keep the existing error UI and typed fallback. A typed request still uses
ElevenLabs for spoken output. Do not replace speech with browser speech,
expo-speech, or OpenAI audio.

## Integrating backend commits

Pull or cherry-pick the backend branch through Git after saving current Replit
work. Inspect conflicts instead of overwriting the frontend from an old ZIP.
The original `gitsafe-backup` remote is retained. GitHub is an additional remote.
No force push or history replacement is required.

Live microphone/playback/GPS tests remain a separate real-device task. The
backend's mock tests cannot establish those outcomes.
