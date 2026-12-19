import type { ReaderField } from "./data.ts";

export const bookKey = ["reader", "wordbook"];

type WordSource = { id: string; code: string; field: ReaderField; createdAt: string; shareUrl: string; text: string; word: string };
export type WordContext = WordSource & {
  position: number | null;
  offset: number | null;
  before: string;
  after: string;
  title: string;
  author: string;
  source: string;
  chapter: string;
};
export type SavedWord = WordSource & {
  lang: string;
  head: string;
  reading: string;
  headReading: string;
  pos: string;
  gloss: string;
  meaning: string;
  updatedAt: string;
  contexts: WordContext[];
};

export function wordKey(lang: string, head: string) {
  return JSON.stringify([lang.trim().toLowerCase(), head.trim().replace(/\s+/g, " ").toLowerCase()]);
}
