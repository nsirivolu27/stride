# Runner metrics: Replit frontend handoff

The metric engine, API, generated clients, and coaching context are implemented.
The mobile screens are unchanged. Continue frontend work in Replit, preserving
the existing design. No background tracking or always-on microphone was added.

## Offline metrics on the phone

Add `"@workspace/activity-core": "workspace:*"` to the mobile package's dependencies
in Replit, then run `pnpm install`. This links an existing workspace package; it
adds no third-party library. Calculate live metrics locally:

```ts
import { analyzeActivity, type ActivityInput } from '@workspace/activity-core';

const snapshot: ActivityInput = {
  startedAtMs: activityStartedAt,
  endedAtMs: observationTime,
  state: finished ? 'finished' : paused ? 'paused' : 'active',
  units: settings.units, // 'km' or 'mi'
  locale: preferredLocale, // e.g. 'en-GB', 'es-MX', 'hi-IN'
  goal: { kind: 'distance', target: 5000 }, // meters, not display units
  segments: activeSegments,
};
const metrics = analyzeActivity(snapshot);
```

Each segment has `startedAtMs`, `endedAtMs`, and `points`. Map an Expo fix to
`{ latitude, longitude, timestampMs: loc.timestamp, accuracyMeters: loc.coords.accuracy }`.
Keep missing accuracy null. Reject duplicate/out-of-order callbacks before
appending them. All timestamps are Unix milliseconds, independent of timezone.

Close the active segment on pause; ignore fixes while paused. Start a new segment
on resume so travel while paused cannot become running distance. For an active
snapshot, the final segment ends at the snapshot observation time. Active time
includes standing still with the timer running: this is **not automatic movement
detection or auto-pause**. A duration goal uses active seconds, e.g.
`{ kind: 'duration', target: 1800 }` for 30 minutes. Use the exported
`METERS_PER_MILE` to convert a goal entered in miles into stored meters.

The server equivalent is `activityAnalyze(snapshot)` from
`@workspace/api-client-react`, or `POST /api/activity/analyze`. It needs no
provider keys and permits 60 requests/minute per IP. Use local calculation for
live tracking; do not call the API for every GPS fix or stop the clock offline.

## Display rules

Use `metrics.display` for formatted distance, speed, pace, active time, and units.
Render null as unavailable, not zero. Zero speed means a measured stationary
interval. Check `quality.status` (`good`, `limited`, `unavailable`) and show a
restrained GPS warning when needed. “Good” only means the fixes passed the checks,
not that the distance was independently verified.

Average and current speed/pace are separate. Current values are null when paused,
finished, or GPS is stale. Completed splits and the partial split are distinct.
Split times exclude manual pauses and are interpolated estimates, not race timing.
Distance-goal progress is null when there is no usable GPS; duration goals still
work. Estimated goal finish time assumes the same average pace and is not a promise.

## Richer conversation

Old voice requests still work. Add `units` and `locale` for basic localization.
Optionally include a snapshot for split/goal/current-speed-aware coaching:

```ts
const reply = await companionVoice({
  mode, personality, audio, format, prompt, history,
  elapsedSeconds: metrics.activeSeconds,
  distanceMeters: metrics.distanceMeters,
  units: settings.units, locale: preferredLocale, activity: snapshot,
});
```

The server recomputes `activity` and uses it instead of legacy totals, returning
optional `reply.metrics`. Top-level units/locale override nested preferences.
All measurement arithmetic happens in code. The language model receives only
aggregate facts and instructions for brief, supportive replies that respect
pauses/completion and avoid pressuring runners. Live model adherence needs testing.

Sending `activity` sends coordinates to your Stride backend for in-memory
processing. Make that behavior clear in the app. The server does not store them,
log request bodies, or forward coordinates to ElevenLabs/the text model. Voice
content and transcripts still go to providers. Local metrics need no transmission.

Use `companionCapabilities()` / `GET /api/companion/capabilities` for language
options. The original Flash v2.5 model has 32 known language codes. `es-MX`, for
example, requests Spanish; a regional accent is not guaranteed. Unsupported
languages for known models return 400 before provider credits are spent. Custom
models return `languageCoverageKnown: false` and `languageCodes: null`; verify
their coverage before offering languages. The list follows
[ElevenLabs' model documentation](https://elevenlabs.io/docs/overview/models/),
checked 2026-11-13. No default model or voice was upgraded.

## Limits to test before release

The initial heuristics reject unknown/>35 m horizontal accuracy, speeds above
15 m/s, and GPS gaps over 30 seconds. The distance deadband is 2–8 m based on
reported accuracy; small forward steps accumulate. Recent speed uses 20 seconds,
needs at least 5 seconds, and is hidden after 15 seconds without a good fix or
below 80% recent coverage. Average and split pace are hidden below 80% total
coverage. These heuristics need real-device calibration in cities, under trees,
on trails, at slow walking speeds, and through stops and signal loss.

Snapshots allow seven days, 256 active segments, and 20,000 total fixes (about
5.5 hours at one fix/second). Do not silently truncate old points and recalculate
as if they covered the full run. Longer/ultra runs need an incremental accumulator
or a tested sampling strategy. Combined audio/track payloads must fit 12 MB.

Verify the required `Intl` APIs on Expo/Hermes devices. Node tests do not establish
native compatibility, microphone/playback quality, GPS accuracy, or locked-screen
tracking. Verify run/walk, pause/move/resume, GPS denial/recovery, offline metrics,
units, languages, personalities, goals, splits, history, and voice error recovery.
Background tracking, continuous listening, authentication, cloud history, and
deployment remain separate scope decisions. Keep the repository private.
