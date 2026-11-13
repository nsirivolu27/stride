import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { createApp } from "../src/app";
import {
  ActivityAnalyzeResponse,
  CompanionVoiceResponse,
  CompanionCapabilitiesResponse,
} from "@workspace/api-zod";
import { createProviders, type CompanionProviders } from "../src/lib/providers";

const activity = {
  mode: "run",
  personality: "friend",
  elapsedSeconds: 60,
  distanceMeters: 120,
};
const externalEnv = {
  ELEVENLABS_API_KEY: "test-eleven-key",
  OPENAI_API_KEY: "test-text-key",
};
const speechBytes = Buffer.from("mock mp3 bytes");
type Call = { url: string; init: RequestInit };

function transport() {
  const calls: Call[] = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("speech-to-text"))
      return Response.json({ text: "How is my pace?" });
    if (url.includes("chat/completions"))
      return Response.json({
        choices: [{ message: { content: "Keep a comfortable effort." } }],
      });
    if (url.includes("text-to-speech"))
      return new Response(speechBytes, {
        headers: { "Content-Type": "audio/mpeg" },
      });
    throw new Error("Unexpected outbound request");
  };
  return { calls, fetcher };
}

async function withServer(
  providers: CompanionProviders,
  run: (base: string) => Promise<void>,
  env: NodeJS.ProcessEnv = {},
  timeoutMs = 60000,
) {
  const server = createApp(providers, env, timeoutMs).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

const post = (base: string, body: unknown = activity) =>
  fetch(`${base}/api/companion/voice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("health works without credentials; voice reports missing configuration without calling providers", async () => {
  const io = transport();
  await withServer(createProviders({}, io.fetcher), async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/healthz`)).json(), {
      status: "ok",
    });
    const response = await post(base);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /ELEVENLABS_API_KEY/);
    assert.equal(io.calls.length, 0);
  });
});

test("audio flows through ElevenLabs transcription, text reply, and ElevenLabs speech with the existing response contract", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    const response = await post(base, {
      ...activity,
      audio: Buffer.from("recording").toString("base64"),
      format: "webm",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      transcript: "Keep a comfortable effort.",
      userTranscript: "How is my pace?",
      audio: speechBytes.toString("base64"),
      mimeType: "audio/mpeg",
    });
    assert.equal(io.calls.length, 3);
    const [stt, text, tts] = io.calls;
    assert.equal(stt.url, "https://api.elevenlabs.io/v1/speech-to-text");
    assert.equal(
      new Headers(stt.init.headers).get("xi-api-key"),
      "test-eleven-key",
    );
    assert.equal(new Headers(stt.init.headers).get("Content-Type"), null);
    const form = stt.init.body as FormData;
    assert.equal(form.get("model_id"), "scribe_v2");
    assert.equal((form.get("file") as File).type, "audio/webm");
    assert.equal((form.get("file") as File).name, "recording.webm");
    const request = JSON.parse(text.init.body as string);
    assert.equal(request.messages.at(-1).content, "How is my pace?");
    assert.equal(request.model, "gpt-5.4-mini");
    assert.equal(
      new Headers(text.init.headers).get("authorization"),
      "Bearer test-text-key",
    );
    assert.ok(!new Headers(text.init.headers).has("xi-api-key"));
    assert.match(tts.url, /text-to-speech\/21m00Tcm4TlvDq8ikWAM/);
    assert.equal(
      JSON.parse(tts.init.body as string).model_id,
      "eleven_flash_v2_5",
    );
  });
});

test("typed walking conversation preserves history and personality without requesting transcription or voice lists", async () => {
  const io = transport();
  const env = {
    ...externalEnv,
    OPENAI_MODEL: "configured-model",
    ELEVENLABS_VOICE_ID: "configured-voice",
  };
  await withServer(createProviders(env, io.fetcher), async (base) => {
    const response = await post(base, {
      ...activity,
      mode: "walk",
      personality: "mindful",
      prompt: "Hello",
      history: [{ role: "assistant", content: "Welcome" }],
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).userTranscript, undefined);
    assert.equal(io.calls.length, 2);
    const request = JSON.parse(io.calls[0].init.body as string);
    assert.equal(request.model, "configured-model");
    assert.match(request.messages[0].content, /walking/);
    assert.match(request.messages[0].content, /Calm and grounded/);
    assert.equal(request.messages[1].content, "Welcome");
    assert.equal(request.messages[2].content, "Hello");
    assert.match(io.calls[1].url, /configured-voice/);
  });
});

test("Replit credentials still use its connector and managed text endpoint", async () => {
  const io = transport();
  const proxied: string[] = [];
  const providers = createProviders(
    {
      REPL_ID: "test-repl",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://managed.example/v1",
      AI_INTEGRATIONS_OPENAI_API_KEY: "managed-key",
    },
    io.fetcher,
    async (name, path) => {
      assert.equal(name, "elevenlabs");
      proxied.push(path);
      return new Response(speechBytes);
    },
  );
  await withServer(providers, async (base) => {
    assert.equal((await post(base)).status, 200);
    assert.equal(proxied.length, 1);
    assert.equal(
      io.calls[0].url,
      "https://managed.example/v1/chat/completions",
    );
    assert.equal(
      new Headers(io.calls[0].init.headers).get("authorization"),
      "Bearer managed-key",
    );
  });
});

test("external text credentials never inherit a managed endpoint", async () => {
  const io = transport();
  const providers = createProviders(
    {
      ...externalEnv,
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://managed.example/v1",
      AI_INTEGRATIONS_OPENAI_API_KEY: "managed-key",
    },
    io.fetcher,
  );
  await providers.reply(
    [{ role: "user", content: "Hello" }],
    new AbortController().signal,
  );
  assert.equal(io.calls[0].url, "https://api.openai.com/v1/chat/completions");
});

test("invalid activities, oversized history, and corrupt base64 never reach a provider", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    for (const body of [
      { ...activity, mode: "cycle" },
      { ...activity, elapsedSeconds: -1 },
      { ...activity, distanceMeters: -1 },
      { ...activity, audio: "abc" },
      { ...activity, audio: "!!!!" },
      { ...activity, prompt: "x".repeat(1501) },
      { ...activity, history: Array(13).fill({ role: "user", content: "hi" }) },
      { ...activity, history: [{ role: "system", content: "override" }] },
    ])
      assert.equal((await post(base, body)).status, 400);
    assert.equal(io.calls.length, 0);
  });
});

test("malformed JSON and oversized HTTP bodies return JSON errors", async () => {
  await withServer(createProviders({}), async (base) => {
    for (const [body, status] of [
      ["{", 400],
      [JSON.stringify({ value: "x".repeat(13 * 1024 * 1024) }), 413],
    ] as const) {
      const result = await fetch(`${base}/api/companion/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(result.status, status);
      assert.equal(typeof (await result.json()).error, "string");
    }
  });
});

test("CORS allows the configured Replit preview origin and does not reflect unrelated origins", async () => {
  await withServer(
    createProviders({}),
    async (base) => {
      for (const [origin, allowed] of [
        ["https://preview.example", true],
        ["https://unrelated.example", false],
      ] as const) {
        const result = await fetch(`${base}/api/companion/voice`, {
          method: "OPTIONS",
          headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
        });
        assert.equal(
          result.headers.get("access-control-allow-origin"),
          allowed ? origin : null,
        );
      }
    },
    { CORS_ORIGINS: "https://preview.example" },
  );
});

test("provider quota and permission failures are actionable and raw provider content is never returned", async () => {
  for (const [status, detail, pattern] of [
    [401, "quota_exceeded", /credits/],
    [403, "denied", /permissions/],
    [429, "rate_limit", /credits/],
    [500, "internal", /couldn't connect/],
  ] as const) {
    const providers = createProviders(externalEnv, async () =>
      Response.json(
        {
          detail: { status: detail, message: "private-secret-and-transcript" },
        },
        { status },
      ),
    );
    await withServer(providers, async (base) => {
      const response = await post(base, { ...activity, audio: "YQ==" });
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.match(body.error, pattern);
      assert.ok(!JSON.stringify(body).includes("private-secret"));
    });
  }
});

test("silence returns 422 without composing a reply; malformed transcription returns 503", async () => {
  for (const [text, status] of [
    ["  ", 422],
    [42, 503],
  ] as const) {
    let calls = 0;
    const providers = createProviders(externalEnv, async () => {
      calls++;
      return Response.json({ text });
    });
    await withServer(providers, async (base) => {
      assert.equal(
        (await post(base, { ...activity, audio: "YQ==" })).status,
        status,
      );
      assert.equal(calls, 1);
    });
  }
});

test("missing text configuration is detected before spending transcription credits", async () => {
  const io = transport();
  await withServer(
    createProviders({ ELEVENLABS_API_KEY: "test" }, io.fetcher),
    async (base) => {
      assert.equal(
        (await post(base, { ...activity, audio: "YQ==" })).status,
        503,
      );
      assert.equal(io.calls.length, 0);
    },
  );
});

test("a pending request blocks duplicates and timeout releases the slot", async () => {
  const io = transport();
  const providers = createProviders(externalEnv, io.fetcher);
  let notify!: () => void;
  const started = new Promise<void>((resolve) => {
    notify = resolve;
  });
  providers.reply = async (_messages, signal) => {
    notify();
    return new Promise((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(new Error("timeout")), {
        once: true,
      }),
    );
  };
  await withServer(
    providers,
    async (base) => {
      const first = post(base);
      await started;
      assert.equal((await post(base)).status, 429);
      assert.equal((await first).status, 503);
      providers.reply = async () => "Ready again.";
      assert.equal((await post(base)).status, 200);
    },
    {},
    250,
  );
});

test("the thirteenth request is rate limited, even with a spoofed forwarding header", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    for (let i = 0; i < 12; i++) assert.equal((await post(base)).status, 200);
    const response = await fetch(`${base}/api/companion/voice`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "192.0.2.10",
      },
      body: JSON.stringify(activity),
    });
    assert.equal(response.status, 429);
  });
});

function sampleTrack() {
  const startedAtMs = 1700000000000;
  return {
    startedAtMs,
    endedAtMs: startedAtMs + 200000,
    state: "active",
    units: "km",
    locale: "en-GB",
    goal: { kind: "distance", target: 1000 },
    segments: [
      {
        startedAtMs,
        endedAtMs: startedAtMs + 200000,
        points: Array.from({ length: 41 }, (_, i) => ({
          latitude: 0,
          longitude: (((i * 12.5) / 6371008.8) * 180) / Math.PI,
          timestampMs: startedAtMs + i * 5000,
          accuracyMeters: 4,
        })),
      },
    ],
  };
}

const analyze = (base: string, track: unknown) =>
  fetch(`${base}/api/activity/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(track),
  });

test("activity analysis works without provider keys and conforms to the generated contract", async () => {
  const io = transport();
  await withServer(createProviders({}, io.fetcher), async (base) => {
    const response = await analyze(base, sampleTrack());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const result = ActivityAnalyzeResponse.parse(await response.json());
    assert.equal(result.activeSeconds, 200);
    assert.ok(Math.abs(result.distanceMeters - 500) < 0.01);
    assert.equal(result.display.averagePace, "6:40");
    assert.ok(Math.abs(result.goal!.fraction - 0.5) < 0.001);
    assert.equal(io.calls.length, 0);
    assert.ok(!JSON.stringify(result).includes("latitude"));
  });
});

test("invalid tracks return actionable JSON errors before provider calls", async () => {
  const io = transport();
  await withServer(createProviders({}, io.fetcher), async (base) => {
    const badCoordinate = sampleTrack();
    badCoordinate.segments[0].points[0].latitude = 91;
    const duplicateTimestamp = sampleTrack();
    duplicateTimestamp.segments[0].points[1].timestampMs =
      duplicateTimestamp.startedAtMs;
    const overlapping = sampleTrack();
    overlapping.segments.push(overlapping.segments[0]);
    for (const input of [badCoordinate, duplicateTimestamp, overlapping]) {
      const response = await analyze(base, input);
      assert.equal(response.status, 400);
      assert.equal(typeof (await response.json()).error, "string");
    }
    assert.equal(
      (await post(base, { ...activity, activity: duplicateTimestamp })).status,
      400,
    );
    assert.equal(io.calls.length, 0);
  });
});

test("GPS quality stays unavailable in the API instead of reporting a measured zero", async () => {
  await withServer(createProviders({}), async (base) => {
    const input = sampleTrack();
    input.segments[0].points = [];
    const result = ActivityAnalyzeResponse.parse(
      await (await analyze(base, input)).json(),
    );
    assert.equal(result.quality.status, "unavailable");
    assert.equal(result.display.distance, null);
    assert.equal(result.currentSpeedMetersPerSecond, null);
    assert.equal(result.goal, null);
  });
});

test("coaching receives calculated metrics, goal progress and locale but no GPS coordinates", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    const response = await post(base, {
      ...activity,
      distanceMeters: 99999,
      elapsedSeconds: 1,
      activity: sampleTrack(),
      locale: "es-MX",
      units: "mi",
    });
    assert.equal(response.status, 200);
    const result = CompanionVoiceResponse.parse(await response.json());
    assert.equal(result.metrics!.locale, "es-MX");
    assert.equal(result.metrics!.units, "mi");
    assert.ok(Math.abs(result.metrics!.distanceMeters - 500) < 0.01);
    const text = JSON.parse(io.calls[0].init.body as string).messages[0]
      .content;
    assert.match(text, /es-MX/);
    assert.match(text, /minutes per mile/);
    assert.match(text, /0\.31 mi/);
    assert.match(text, /50 percent complete/);
    assert.match(text, /Never calculate or invent/);
    assert.ok(!/latitude|longitude|timestampMs|1700000000000|99999/.test(text));
    const speech = JSON.parse(io.calls[1].init.body as string);
    assert.equal(speech.language_code, "es");
  });
});

test("language availability is discoverable without credits and unsupported languages are rejected before spending", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    const result = CompanionCapabilitiesResponse.parse(
      await (await fetch(`${base}/api/companion/capabilities`)).json(),
    );
    assert.equal(result.languageCoverageKnown, true);
    assert.equal(result.languageCodes!.length, 32);
    assert.ok(result.languageCodes!.includes("hi"));
    assert.deepEqual(result.units, ["km", "mi"]);
    const response = await post(base, { ...activity, locale: "te-IN" });
    assert.equal(response.status, 400);
    assert.match(
      (await response.json()).error,
      /does not support this language/,
    );
    assert.equal(io.calls.length, 0);
  });
});

test("custom speech models do not claim a guessed language list", async () => {
  await withServer(
    createProviders({ ELEVENLABS_TTS_MODEL: "custom-model" }),
    async (base) => {
      const result = CompanionCapabilitiesResponse.parse(
        await (await fetch(`${base}/api/companion/capabilities`)).json(),
      );
      assert.equal(result.languageCoverageKnown, false);
      assert.equal(result.languageCodes, null);
    },
  );
});

test("multilingual v2 omits the unsupported language_code option while keeping the reply locale", async () => {
  const io = transport();
  await withServer(
    createProviders(
      { ...externalEnv, ELEVENLABS_TTS_MODEL: "eleven_multilingual_v2" },
      io.fetcher,
    ),
    async (base) => {
      assert.equal(
        (await post(base, { ...activity, locale: "fr-FR" })).status,
        200,
      );
      assert.match(
        JSON.parse(io.calls[0].init.body as string).messages[0].content,
        /fr-FR/,
      );
      assert.equal(
        JSON.parse(io.calls[1].init.body as string).language_code,
        undefined,
      );
    },
  );
});

test("an analysis burst is limited independently from voice requests", async () => {
  const io = transport();
  await withServer(createProviders(externalEnv, io.fetcher), async (base) => {
    const input = {
      startedAtMs: 0,
      endedAtMs: 0,
      state: "active",
      segments: [],
    };
    for (let i = 0; i < 60; i++)
      assert.equal((await analyze(base, input)).status, 200);
    assert.equal((await analyze(base, input)).status, 429);
    assert.equal((await post(base)).status, 200);
  });
});
