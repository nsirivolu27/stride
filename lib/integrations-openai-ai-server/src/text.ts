import OpenAI from "openai";

// Only the text client is imported by Stride; unused image/audio helpers are
// deliberately not loaded, so missing Replit credentials cannot block startup.
export function createTextClient(
  env: NodeJS.ProcessEnv = process.env,
  fetcher?: typeof fetch,
) {
  const external = Boolean(env.OPENAI_API_KEY);
  const apiKey = external
    ? env.OPENAI_API_KEY
    : env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const baseURL = external
    ? env.OPENAI_BASE_URL
    : env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey || (!external && !baseURL)) {
    throw new Error("Text provider is not configured");
  }
  return new OpenAI({
    apiKey,
    baseURL,
    maxRetries: 0,
    timeout: 60000,
    fetch: fetcher,
  });
}
