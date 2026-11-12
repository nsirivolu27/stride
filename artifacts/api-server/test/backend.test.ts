import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { createApp } from "../src/app";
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
