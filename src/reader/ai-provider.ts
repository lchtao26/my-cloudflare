export type ReaderAiProvider = "ai302" | "openai";

export function isReaderAiProvider(value: unknown): value is ReaderAiProvider {
  return value === "ai302" || value === "openai";
}
