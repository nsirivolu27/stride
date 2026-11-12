import { ReplitConnectors } from "@replit/connectors-sdk";
import { createTextClient } from "@workspace/integrations-openai-ai-server/text";

export class VoiceProviderError extends Error {}

type Message = { role: "system" | "user" | "assistant"; content: string };
type SpeechRequest = {
  body: FormData | Record<string, unknown>;
  signal: AbortSignal;
};

export interface CompanionProviders {
  voiceId: string;
  speechModel: string;
  transcriptionModel: string;
  checkConfiguration(): void;
  elevenLabs(path: string, request: SpeechRequest): Promise<Response>;
  reply(messages: Message[], signal: AbortSignal): Promise<string>;
}

export function createProviders(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  proxy?: ReplitConnectors["proxy"],
): CompanionProviders {
  let connectors: ReplitConnectors | undefined;
  const useReplit = Boolean(env.REPL_ID);
  return {
    voiceId: env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM",
    speechModel: env.ELEVENLABS_TTS_MODEL || "eleven_flash_v2_5",
    transcriptionModel: env.ELEVENLABS_STT_MODEL || "scribe_v2",
    checkConfiguration() {
      if (!env.ELEVENLABS_API_KEY && !useReplit) {
        throw new VoiceProviderError(
          "Configure ELEVENLABS_API_KEY on the server to enable voice.",
        );
      }
      if (
        !env.OPENAI_API_KEY &&
        !(
          env.AI_INTEGRATIONS_OPENAI_API_KEY &&
          env.AI_INTEGRATIONS_OPENAI_BASE_URL
        )
      ) {
        throw new VoiceProviderError(
          "Configure a text-model provider on the server to enable conversation.",
        );
      }
    },
    async elevenLabs(path, { body, signal }) {
      if (env.ELEVENLABS_API_KEY) {
        const multipart = body instanceof FormData;
        return fetcher(`https://api.elevenlabs.io${path}`, {
          method: "POST",
          headers: {
            "xi-api-key": env.ELEVENLABS_API_KEY,
            ...(!multipart ? { "Content-Type": "application/json" } : {}),
          },
          body: multipart ? body : JSON.stringify(body),
          signal,
        });
      }
      if (!useReplit)
        throw new VoiceProviderError(
          "Configure ELEVENLABS_API_KEY on the server to enable voice.",
        );
      connectors ??= proxy ? undefined : new ReplitConnectors();
      const request = proxy ?? connectors!.proxy.bind(connectors);
      return request("elevenlabs", path, {
        method: "POST",
        body,
        signal,
        ...(body instanceof FormData
          ? {}
          : { headers: { "Content-Type": "application/json" } }),
      });
    },
    async reply(messages, signal) {
      const completion = await createTextClient(
        env,
        fetcher,
      ).chat.completions.create(
        {
          model: env.OPENAI_MODEL || "gpt-5.4-mini",
          max_completion_tokens: 8192,
          messages,
        },
        { signal },
      );
      const transcript = completion.choices[0]?.message.content?.trim();
      if (!transcript) throw new Error("Companion returned an empty reply");
      return transcript;
    },
  };
}

export async function checkElevenLabs(response: Response): Promise<void> {
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as {
    detail?: { status?: string };
  } | null;
  if (response.status === 429 || body?.detail?.status === "quota_exceeded") {
    throw new VoiceProviderError(
      "ElevenLabs voice credits or request limit reached. Please check your ElevenLabs account.",
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new VoiceProviderError(
      "Check the server's ElevenLabs key and its text-to-speech and speech-to-text permissions.",
    );
  }
  throw new Error(`ElevenLabs request failed (${response.status})`);
}
