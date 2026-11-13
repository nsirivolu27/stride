// Supported model languages from https://elevenlabs.io/docs/overview/models/
// (checked 2026-11-13). Locale formatting is separate from voice availability.
const multilingualV2 = [
  "en",
  "ja",
  "zh",
  "de",
  "hi",
  "fr",
  "ko",
  "pt",
  "it",
  "es",
  "id",
  "nl",
  "tr",
  "fil",
  "pl",
  "sv",
  "bg",
  "ro",
  "ar",
  "cs",
  "el",
  "fi",
  "hr",
  "ms",
  "sk",
  "da",
  "ta",
  "uk",
  "ru",
];
export function speechLanguages(model: string): string[] | null {
  if (model === "eleven_flash_v2_5" || model === "eleven_turbo_v2_5")
    return [...multilingualV2, "hu", "no", "vi"];
  if (model === "eleven_multilingual_v2") return [...multilingualV2];
  if (
    model === "eleven_flash_v2" ||
    model === "eleven_turbo_v2" ||
    model === "eleven_monolingual_v1"
  )
    return ["en"];
  // Do not guess language coverage for a custom configured model.
  return null;
}

export function speechLanguage(locale: string): string {
  const language = new Intl.Locale(locale).language;
  return language === "nb" || language === "nn" ? "no" : language;
}
