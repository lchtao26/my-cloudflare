export type ReaderAiProvider = "ai302" | "openai";

export function isReaderAiProvider(value: unknown): value is ReaderAiProvider {
  return value === "ai302" || value === "openai";
}

const providerKey = "reader-ai-provider";
let tabProvider: ReaderAiProvider = "ai302";
let unsaved = false;

export function readAiProvider(): ReaderAiProvider {
  if (!unsaved) {
    try {
      const saved = localStorage.getItem(providerKey);
      tabProvider = isReaderAiProvider(saved) ? saved : "ai302";
    } catch {
      return tabProvider;
    }
  }
  return tabProvider;
}

export function rememberAiProvider(provider: ReaderAiProvider) {
  tabProvider = provider;
  try {
    localStorage.setItem(providerKey, provider);
    unsaved = false;
  } catch {
    unsaved = true;
  }
}
