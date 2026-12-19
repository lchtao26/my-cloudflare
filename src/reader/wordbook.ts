import type { ReaderField } from "./data.ts";

export const publicWordbookPath = "/api/public/wordbook";

type WordEntry = { lang: string; head: string; word: string; reading: string; headReading: string; pos: string; gloss: string; text: string; meaning: string };
export type SavedWord = WordEntry & { id: string; code: string; field: ReaderField; createdAt: string; shareUrl: string };

export function wordKey(lang: string, head: string) {
  return JSON.stringify([lang.trim().toLowerCase(), head.trim().toLowerCase()]);
}
