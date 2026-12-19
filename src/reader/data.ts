export const READ_CATEGORIES = [
  { id: "all", label: "全部" },
  { id: "reading", label: "书刊" },
  { id: "favorites", label: "收藏" },
] as const;
export type ReadCategory = (typeof READ_CATEGORIES)[number]["id"] | "highlights";

export function readCategory(value: unknown): ReadCategory {
  if (value === "highlights") return "highlights";
  if (value === "likes") return "favorites";
  if (value === "weekly" || value === "novel") return "reading";
  return READ_CATEGORIES.find(category => category.id === value)?.id ?? "all";
}

export function categoryTab(category: ReadCategory): string | undefined {
  if (category === "all") return undefined;
  if (category === "favorites") return "likes";
  return category;
}

export type PublicCursorPage<T> = {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
};

export type ReaderItem = {
  code: string;
  title: string;
  titleLang: string;
  source: string;
  author: string;
};

export function readerByline(item: Pick<ReaderItem, "source" | "author">) {
  const source = item.source.trim();
  const author = item.author.trim();
  return { source, author: source === author ? "" : author };
}

export type ReaderHighlight = {
  id: string;
  code: string;
  field: ReaderField;
  quote: string;
  article: ReaderItem | null;
  located: boolean;
};

export type UnlocatedHighlight = {
  id: string;
  field: ReaderField;
  quote: string;
};

export type ReaderList = { kind: "articles"; items: ReaderItem[]; hasMore: boolean } | { kind: "highlights"; items: ReaderHighlight[]; hasMore: boolean; available: boolean };

export type ReaderSearchResult = {
  query: string;
  items: (ReaderItem & { snippet?: string })[];
  hasMore: boolean;
  nextCursor: string | null;
};

export type ReaderField = "original" | "translation" | "terms";
import type { MarkdownNode } from "./explanation-markdown.ts";

type ReaderPart = { text: string; markdown?: MarkdownNode[] } | { image: string };
export type ReaderParagraph = { parts: ReaderPart[]; quote: string; start: number; end: number };
export type ResolvedHighlight = { id: string; field: string; start: number; end: number };

export type ReaderArticle = {
  item: ReaderItem;
  lang: string;
  originalLang: string;
  originalTitle: string;
  originalUrl: string | null;
  publisher: string;
  chapter: string;
  date: string;
  body: ReaderParagraph[];
  field: ReaderField;
  original: ReaderParagraph[];
  terms: ReaderParagraph[];
  actions: null | {
    favorite: boolean;
    notionUrl: string;
    highlightsEnabled: boolean;
    highlights: ResolvedHighlight[];
    unlocatedHighlights: UnlocatedHighlight[];
  };
};

export function readPage(value: unknown): number {
  const page = typeof value === "number" || typeof value === "string" ? String(value) : "";
  return /^[1-9]\d{0,2}$/.test(page) ? Number(page) : 1;
}
