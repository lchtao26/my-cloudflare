import { captureException, logger } from "@sentry/core";
import { generateRssFeed, type RssFeed } from "feedsmith";
import { canonicalText, hashText, resolveAnchor } from "./reader/highlight-anchor.ts";
import { formatMatchedOriginalUnits, resolveOriginalUnits, type OriginalMatchScope } from "./reader/paragraph-lines.ts";
import { formatText } from "./format-text.ts";
import { addInstapaper, instapaperFeed } from "./reader/instapaper.ts";
import { favoriteRequest, type FavoriteBindings } from "./reader/favorite.ts";
import { explanationMarkdown, type MarkdownNode } from "./reader/explanation-markdown.ts";
import { EINK_STYLE } from "./reader/style.ts";
import { readCategory, readPage, type ReadCategory, type ReaderArticle, type ReaderItem, type ReaderList, type ReaderParagraph, type ReaderSearchResult, type ResolvedHighlight, type UnlocatedHighlight } from "./reader/data.ts";
import {
  decodeOpenApiCursor,
  encodeOpenApiCursor,
  isValidNotionCursor,
  OPEN_API_FAVORITES_PATH,
  OPEN_API_FAVORITES_TAG,
  OPEN_API_HIGHLIGHTS_PATH,
  OPEN_API_HIGHLIGHTS_TAG,
  openApiCanonicalRedirect,
  openApiError,
  openApiJsonResponse,
  parseOpenApiRequest,
  purgeOpenApiCache,
  resolvePublicOrigin,
  type HighlightsCursorPayload,
  type OpenApiCacheContext,
  type PublicArticleSummary,
  type PublicFavoriteItem,
  type PublicHighlightItem,
} from "./reader/open-api.ts";

const NOTION_VERSION = "2026-03-11";
const FEED_TITLE = "书籍推荐";
const FEED_DESCRIPTION = "来自 Notion「书籍推荐」的书目 RSS";
const NOTION_PAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOOK_FEED_PATH = "/book.xml";
const BOOK_ASSET_PREFIX = "/book/p";
const READ_LIST_PATH = "/read";
const READ_SEARCH_PATH = "/read/search";
const READ_DETAIL_PREFIX = "/r";
const READ_FEED_PATH = "/read.xml";
const READ_ASSET_PREFIX = "/read/p";
const SHORT_SHARE_PREFIX = "/s";
// Notion ID property whose auto-increment number becomes the detail and share code.
const SHORT_ID_PROPERTY = "ID";
// Codes are a keyed 32-bit Feistel permutation of the ID, written as 6 base62 characters.
// IDs stay below 2^20, so a random code decodes to a valid ID only about 1 time in 4096.
// Changing the keys or alphabet breaks every detail and share link already sent out.
const SHORT_ID_LIMIT = 2 ** 20;
const JEV_CANDIDATE_RADIUS = 3;
const JEV_CANDIDATE_TEXT_LIMIT = 1200;
const SHARE_CODE_KEYS = [0x3c6e, 0xa54f, 0x510e, 0x9b05];
const SHARE_CODE_ALPHABET = "hqAiRYEFKT2xePmzuOfgrw4dBbNscH78S9kI30LQjpaGUJXonCMZ6ly15DtWvV";
const SHARE_CODE = /^[0-9A-Za-z]{6}$/;
const FEED_ITEM_LIMIT = 30;
const READER_PAGE_SIZE = 10;
const SEARCH_PAGE_SIZE = 20;
const SEARCH_MAX_LENGTH = 200;
const SEARCH_MAX_TERMS = 5;
const SEARCH_MAX_BATCHES = 5;
const SEARCH_CURSOR = /^[\x21-\x7e]{1,1024}$/;

const SEARCH_TEXT_FIELDS = [
  { property: "标题", kind: "title" },
  { property: "标题翻译", kind: "rich_text" },
  { property: "出处", kind: "rich_text" },
  { property: "作者", kind: "rich_text" },
  { property: "出版方", kind: "rich_text" },
  { property: "章节", kind: "rich_text" },
  { property: "正文翻译", kind: "rich_text" },
  { property: "正文", kind: "rich_text" },
  { property: "专有名词与术语", kind: "rich_text" },
] as const;

export function normalizeSearchQuery(raw: string | null): string {
  return (raw ?? "").trim().slice(0, SEARCH_MAX_LENGTH);
}

export function excerptSearchFilter(query: string): object | null {
  const terms: string[] = [];
  for (const part of normalizeSearchQuery(query).split(/\s+/)) {
    if (!part || terms.includes(part)) continue;
    terms.push(part);
    if (terms.length >= SEARCH_MAX_TERMS) break;
  }
  if (!terms.length) return null;
  const readable = {
    or: [
      { property: "正文翻译", rich_text: { is_not_empty: true } },
      { property: "原文语言", select: { equals: "中文" } },
    ],
  };
  return {
    and: [
      readable,
      ...terms.map(term => ({
        or: SEARCH_TEXT_FIELDS.map(field => (field.kind === "title" ? { property: field.property, title: { contains: term } } : { property: field.property, rich_text: { contains: term } })),
      })),
    ],
  };
}

function shareCodeRound(half: number, key: number): number {
  let value = Math.imul(half ^ key, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) & 0xffff;
}

export function shareCode(id: number): string {
  let left = id >>> 16;
  let right = id & 0xffff;
  for (const key of SHARE_CODE_KEYS) [left, right] = [right, left ^ shareCodeRound(right, key)];
  let value = left * 0x10000 + right;
  const digits: number[] = [];
  for (let i = 0; i < 6; i++) {
    digits.unshift(value % 62);
    value = Math.floor(value / 62);
  }
  // 2^32 only reaches the first five leading digits; mixing in the rest spreads the first character.
  digits[0] = digits.reduce((sum, digit) => sum + digit, 0) % 62;
  return digits.map(digit => SHARE_CODE_ALPHABET[digit]).join("");
}

export function shareCodeId(code: string): number | null {
  if (!SHARE_CODE.test(code)) return null;
  const digits = Array.from(code, char => SHARE_CODE_ALPHABET.indexOf(char));
  digits[0] = (((digits[0]! - digits.slice(1).reduce((sum, digit) => sum + digit, 0)) % 62) + 62) % 62;
  const value = digits.reduce((total, digit) => total * 62 + digit, 0);
  if (value >= 2 ** 32) return null;
  let left = Math.floor(value / 0x10000);
  let right = value & 0xffff;
  for (const key of [...SHARE_CODE_KEYS].reverse()) [left, right] = [right ^ shareCodeRound(left, key), left];
  const id = left * 0x10000 + right;
  return id > 0 && id < SHORT_ID_LIMIT ? id : null;
}

function pathCodeId(path: string, prefix: string): number | null {
  if (!path.startsWith(`${prefix}/`)) return null;
  return shareCodeId(path.slice(prefix.length + 1));
}

function categoryFilter(category: ReadCategory): object | undefined {
  if (category !== "reading") return undefined;
  return {
    or: [
      { property: "原文链接", url: { contains: "bunshun.jp/denshiban/articles/" } },
      { property: "备注", rich_text: { contains: "bunshun.jp/denshiban/articles/" } },
      { property: "提取来源", select: { equals: "epub" } },
    ],
  };
}

type RichText = { plain_text?: string; href?: string | null; text?: { content?: string; link?: { url?: string } | null } };

type NotionFile = {
  name?: string;
  type?: string;
  file?: { url?: string };
  external?: { url?: string };
};

type NotionProperty = {
  type?: string;
  checkbox?: boolean;
  title?: RichText[];
  rich_text?: RichText[];
  url?: string | null;
  files?: NotionFile[];
  select?: { name?: string } | null;
  date?: { start?: string } | null;
  unique_id?: { number?: number | null } | null;
};

type WorkerBindings = FavoriteBindings & {
  HIGHLIGHTS_DB?: D1Database;
  AI302_API_KEY?: string;
  INSTAPAPER_CONSUMER_ID?: string;
  INSTAPAPER_CONSUMER_SECRET?: string;
  INSTAPAPER_OAUTH_TOKEN?: string;
  INSTAPAPER_OAUTH_TOKEN_SECRET?: string;
  NOTION_TOKEN?: string;
  NOTION_DATA_SOURCE_ID?: string;
  NOTION_EXCERPTS_DATA_SOURCE_ID?: string;
  NOTION_EXCERPTS_VIEW_ID?: string;
  NOTION_EXCERPTS_FAVORITES_VIEW_ID?: string;
  PUBLIC_ORIGIN?: string;
};

type ConfiguredBindings = {
  NOTION_TOKEN: string;
  NOTION_DATA_SOURCE_ID: string;
};

type NotionView = {
  object?: string;
  id?: string;
  name?: string;
  data_source_id?: string;
  filter?: object | null;
  sorts?: object[] | null;
  quick_filters?: Record<string, object> | null;
};

export type NotionPage = {
  id?: string;
  parent?: { type?: string; data_source_id?: string };
  url?: string | null;
  last_edited_time?: string;
  created_time?: string;
  properties?: Record<string, NotionProperty | undefined>;
};

type NotionQuery = {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
  request_status?: { type?: string };
};

type Excerpt = {
  id: string;
  title: string;
  originalTitle: string;
  body: string;
  originalBody?: string;
  readerMarkdown?: { body: string; original: string; terms: string };
  chinese: boolean;
  /** BCP 47 tag for the displayed body (translations are Chinese). */
  lang: string;
  titleLang: string;
  originalLang: string;
  terms: string;
  sourceTitle: string;
  author: string;
  chapter: string;
  publisher: string;
  originalUrl: string | null;
  publishedDate: string;
  link: string;
  pubDate: Date | null;
  updatedAt: string | null;
  /** Obfuscated Notion ID number used in detail and share URLs. */
  code: string;
  favorite?: boolean;
};

export type Book = {
  id: string;
  title: string;
  author: string;
  authorIntro: string;
  summary: string;
  link: string;
  hasCover: boolean;
  publisher: string;
  sourceName: string;
  sourceUrl: string | null;
  pubDate: Date | null;
};

function htmlText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function displayText(value: string): string {
  return htmlText(value);
}

/** Format visible e-ink text before escaping it for HTML. */
function einkText(value: string): string {
  return htmlText(formatText(value));
}

function textProperty(properties: NotionPage["properties"], name: string, includeLinks = false): string {
  const property = properties?.[name];
  if (property?.type !== "title" && property?.type !== "rich_text") return "";
  const parts = property.type === "title" ? property.title : property.rich_text;
  return (parts ?? [])
    .map(part => {
      const text = part.plain_text ?? part.text?.content ?? "";
      if (!includeLinks) return text;
      const href = externalUrl(part.href ?? part.text?.link?.url);
      const label = text.trim();
      if (!href || !label || /[\r\n]|<br\s*\/?\s*>/i.test(label)) return text;
      const escapedLabel = label.replace(/[!-/:-@\[-`{-~]/g, "\\$&");
      const destination = href.replace(/[&\\<>]/g, "\\$&");
      return text.replace(label, () => `[${escapedLabel}](<${destination}>)`);
    })
    .join("")
    .trim();
}

function selectProperty(properties: NotionPage["properties"], name: string): string {
  const property = properties?.[name];
  if (property?.type !== "select") return "";
  return property.select?.name?.trim() ?? "";
}

/** Chinese posts use the original title/body; other entries use translations. */
function usesOriginalContent(properties: NotionPage["properties"]): boolean {
  return selectProperty(properties, "原文语言") === "中文";
}

/** Source language is also needed for original titles alongside Chinese translations. */
function excerptOriginalLang(properties: NotionPage["properties"]): string {
  const language = selectProperty(properties, "原文语言");
  if (language === "日文") return "ja";
  if (language === "英文") return "en";
  return "zh-CN";
}

function externalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function coverFileUrl(page: NotionPage): string | null {
  const property = page.properties?.["封面"];
  if (property?.type !== "files" || !Array.isArray(property.files)) return null;
  for (const file of property.files) {
    const url = file.type === "external" ? file.external?.url : file.type === "file" ? file.file?.url : undefined;
    const href = externalUrl(url);
    if (href) return href;
  }
  return null;
}

export function bookFromPage(page: NotionPage): Book | null {
  const properties = page.properties ?? {};
  const title = textProperty(properties, "书名");
  const externalLink = properties["详情链接"];
  const link = externalUrl(externalLink?.type === "url" ? externalLink.url : null) ?? externalUrl(page.url);
  if (!title || !link || !page.id) return null;

  const recommendation = properties["推荐来源"];
  const date = new Date(page.created_time ?? page.last_edited_time ?? "");
  return {
    id: page.id,
    title,
    author: textProperty(properties, "作者"),
    authorIntro: textProperty(properties, "作者介绍"),
    summary: textProperty(properties, "简介"),
    link,
    hasCover: coverFileUrl(page) !== null,
    publisher: textProperty(properties, "出版社 / 品牌"),
    sourceName: selectProperty(properties, "来源"),
    sourceUrl: externalUrl(recommendation?.type === "url" ? recommendation.url : null),
    pubDate: Number.isNaN(date.getTime()) ? null : date,
  };
}

function itemDescription(book: Book, feedUrl: string): string {
  const author = [book.author, book.authorIntro]
    .filter(Boolean)
    .map(value => displayText(value))
    .join(" | ");
  const lines = [`作者：${author}`, `简介：${displayText(book.summary)}`];
  if (book.publisher) lines.push(`出版社：${displayText(book.publisher)}`);
  if (book.sourceName) {
    const name = displayText(book.sourceName);
    const source = book.sourceUrl ? `<a href="${htmlText(book.sourceUrl)}">${name}</a>` : name;
    lines.push(`来源：${source}`);
  }
  if (book.hasCover) {
    const src = htmlText(`${new URL(feedUrl).origin}${BOOK_ASSET_PREFIX}/${encodeURIComponent(book.id)}`);
    lines.push(`<img src="${src}" alt="封面" />`);
  }
  return lines.join("<br /><br />\n");
}

export function renderFeed(books: Book[], feedUrl: string): string {
  const items: Array<RssFeed.Item<Date>> = books.map(book => {
    const item: RssFeed.Item<Date> = {
      title: formatText(book.title),
      link: book.link,
      description: itemDescription(book, feedUrl),
      guid: { value: `notion:${book.id}`, isPermaLink: false },
    };
    if (book.pubDate) item.pubDate = book.pubDate;
    return item;
  });

  return generateRssFeed({
    title: FEED_TITLE,
    link: feedUrl,
    description: FEED_DESCRIPTION,
    language: "zh-CN",
    atom: {
      links: [{ href: feedUrl, rel: "self", type: "application/rss+xml" }],
    },
    items,
  });
}

export function excerptFromPage(page: NotionPage): Excerpt | null {
  const properties = page.properties;
  const chinese = selectProperty(properties, "原文语言") === "中文";
  const useOriginal = usesOriginalContent(properties);
  const body = useOriginal ? textProperty(properties, "正文") : textProperty(properties, "正文翻译");
  const link = externalUrl(page.url);
  const uniqueId = properties?.[SHORT_ID_PROPERTY];
  const shortId = uniqueId?.type === "unique_id" ? uniqueId.unique_id?.number : null;
  const validShortId = typeof shortId === "number" && Number.isInteger(shortId) && shortId > 0 && shortId < SHORT_ID_LIMIT;
  if (!link || !page.id || !body || !validShortId) return null;
  const originalTitle = textProperty(properties, "标题");
  const translatedTitle = useOriginal ? "" : textProperty(properties, "标题翻译");
  const originalLang = excerptOriginalLang(properties);
  const originalLink = properties?.["原文链接"];
  const published = properties?.["发布日期"];
  const date = new Date(page.created_time ?? page.last_edited_time ?? "");
  const edited = page.last_edited_time ? new Date(page.last_edited_time) : null;
  return {
    id: page.id,
    title: translatedTitle || originalTitle || "无标题",
    originalTitle,
    body,
    originalBody: useOriginal ? "" : textProperty(properties, "正文"),
    chinese,
    lang: useOriginal ? originalLang : "zh-CN",
    titleLang: translatedTitle || !originalTitle ? "zh-CN" : originalLang,
    originalLang,
    terms: textProperty(properties, "专有名词与术语"),
    sourceTitle: textProperty(properties, "出处"),
    author: textProperty(properties, "作者"),
    chapter: textProperty(properties, "章节"),
    publisher: textProperty(properties, "出版方"),
    originalUrl: externalUrl(originalLink?.type === "url" ? originalLink.url : null),
    publishedDate: published?.type === "date" ? (published.date?.start?.slice(0, 10) ?? "") : "",
    link,
    pubDate: Number.isNaN(date.getTime()) ? null : date,
    updatedAt: edited && !Number.isNaN(edited.getTime()) ? edited.toISOString() : null,
    code: shareCode(shortId),
    favorite: properties?.["已收藏"]?.type === "checkbox" && properties["已收藏"]?.checkbox === true,
  };
}

function excerptDetailUrl(feedUrl: string, code: string): string {
  return `${new URL(feedUrl).origin}${READ_DETAIL_PREFIX}/${code}`;
}

// Stop a caption at the next image so a standalone opening tag cannot consume it.
const IMAGE_TAG = /<image\s+source="notion-file-block:\/\/([0-9a-f-]{36})\/([0-9a-f-]{36})(?:\?[^"<>]*)?"\s*(?:\/>|>(?:((?:(?!<image\b)[\s\S])*?)<\/image>)?)/gi;
// RSS only needs the first source ids; skip matching the rest of the tag or caption body.
const IMAGE_SOURCE = /<image\s+source="notion-file-block:\/\/([0-9a-f-]{36})\/([0-9a-f-]{36})/gi;
const HTML_IMG = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;

function excerptDescription(excerpt: Excerpt, feedUrl: string): string | undefined {
  let earliest: { index: number; html: string } | undefined;

  if (NOTION_PAGE_ID.test(excerpt.id)) {
    for (const match of excerpt.body.matchAll(IMAGE_SOURCE)) {
      const blockId = match[1]!;
      const fileId = match[2]!;
      if (!NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) continue;
      const src = htmlText(`${new URL(feedUrl).origin}${READ_ASSET_PREFIX}/${excerpt.id}/${blockId}`);
      earliest = { index: match.index ?? 0, html: `<img src="${src}" alt="正文图片" />` };
      break;
    }
  }

  for (const match of excerpt.body.matchAll(HTML_IMG)) {
    const href = externalUrl(match[1] || match[2]);
    if (!href) continue;
    const index = match.index ?? 0;
    if (earliest && earliest.index <= index) break;
    earliest = { index, html: `<img src="${htmlText(href)}" alt="正文图片" />` };
    break;
  }

  return earliest?.html;
}

export function renderExcerptFeed(excerpts: Excerpt[], feedUrl: string): string {
  return generateRssFeed({
    title: "阅读节选",
    link: feedUrl,
    description: "来自 Notion「阅读节选」的书籍、杂志与网页译文及中文原文 RSS",
    language: "zh-CN",
    atom: { links: [{ href: feedUrl, rel: "self", type: "application/rss+xml" }] },
    items: excerpts.map(excerpt => {
      const item: RssFeed.Item<Date> = {
        title: formatText(excerpt.title),
        link: excerptDetailUrl(feedUrl, excerpt.code),
        guid: { value: `notion:${excerpt.id}`, isPermaLink: false },
      };
      const description = excerptDescription(excerpt, feedUrl);
      if (description) item.description = description;
      if (excerpt.pubDate) item.pubDate = excerpt.pubDate;
      return item;
    }),
  });
}

function einkDocument(title: string, body: string, panguedTitle = false, afterMain = "", bodyClass = ""): string {
  const bodyAttrs = bodyClass ? ` class="${bodyClass}"` : "";
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="application-name" content="Reader" />',
    '<meta name="apple-mobile-web-app-title" content="Reader" />',
    `<meta name="viewport" content="width=device-width, initial-scale=1${bodyClass === "read-list" ? ", viewport-fit=cover" : ""}" />`,
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/manifest.webmanifest" />',
    `<title>${panguedTitle ? einkText(title) : displayText(title)}</title>`,
    `<style>${EINK_STYLE}</style>`,
    "</head>",
    `<body${bodyAttrs}>\n<main>\n${body}\n</main>${afterMain ? `\n${afterMain}` : ""}\n</body>`,
    "</html>",
  ].join("\n");
}

type HighlightRow = {
  id: string;
  excerpt_number: number;
  excerpt_page_id: string;
  field: "original" | "translation" | "terms";
  start: number;
  end: number;
  quote: string;
  prefix: string;
  suffix: string;
  body_hash: string;
  created_at: string;
};

function fieldSource(excerpt: Excerpt, field: string) {
  return field === "translation" ? (!excerpt.chinese ? excerpt.body : "") : field === "original" ? (excerpt.chinese ? excerpt.body : excerpt.originalBody || "") : field === "terms" ? excerpt.terms : "";
}

function bodyText(excerpt: Excerpt, field: string): string | null {
  const raw = fieldSource(excerpt, field);
  if (!raw) return null;
  return canonicalText(
    readerParagraphs(raw, excerpt.id, "")
      .map(({ quote }) => quote)
      .join(""),
  );
}

function explainContext(excerpt: Excerpt, field: string, ranges: Array<{ start: number; end: number }>, mode: "paragraph" | "around") {
  const raw = fieldSource(excerpt, field);
  if (!raw) return "";
  const paragraphs = readerParagraphs(raw, excerpt.id, "").filter(paragraph => paragraph.end > paragraph.start);
  const index = paragraphs.findIndex(paragraph => paragraph.start <= ranges[0]!.start && ranges[0]!.start < paragraph.end);
  if (index < 0) return "";
  const chosen = mode === "paragraph" ? paragraphs.slice(Math.max(0, index - 1), index + 2) : [paragraphs[index - 1], paragraphs[index + 1]].filter(paragraph => paragraph !== undefined);
  return chosen
    .map(paragraph => paragraph.quote.trim())
    .filter(Boolean)
    .join("\n\n");
}

async function resolveHighlights(excerpt: Excerpt, rows: HighlightRow[]): Promise<ResolvedHighlight[]> {
  const fields = new Map<string, { text: string; hash: string }>();
  for (const field of ["original", "translation", "terms"]) {
    const text = bodyText(excerpt, field);
    if (text !== null) fields.set(field, { text, hash: await hashText(text) });
  }
  return rows.flatMap(row => {
    const body = fields.get(row.field);
    if (!body || row.excerpt_page_id !== excerpt.id) return [];
    const range = resolveAnchor(body.text, body.hash, { ...row, bodyHash: row.body_hash });
    return range ? [{ id: row.id, field: row.field, ...range }] : [];
  });
}

function highlightError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

function logOriginalRefineFailure(metadata: Record<string, string | number | boolean>) {
  logger.error("Original fragment match failed", metadata);
  console.error("Original fragment match failed", metadata);
}

function throwIfClientAborted(signal: AbortSignal) {
  if (!signal.aborted) return;
  const reason: unknown = signal.reason;
  if (reason instanceof Error) throw reason;
  throw new DOMException("The operation was aborted.", "AbortError");
}

function originalFragmentIndices(text: string, count: number): number[] | null {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const source = fenced ? fenced[1]! : trimmed;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { indices?: unknown }).indices)) return null;
  const indices: number[] = [];
  for (const value of (parsed as { indices: unknown[] }).indices) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < count) indices.push(value);
  }
  return indices.length > 0 ? indices : null;
}

async function fetchHighlightExcerpts(env: ConfiguredBindings, ids: number[]): Promise<Map<number, Excerpt>> {
  const found = new Map<number, Excerpt>();
  for (let offset = 0; offset < ids.length; offset += 50) {
    const batch = ids.slice(offset, offset + 50);
    let cursor: string | undefined;
    do {
      const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
        body: JSON.stringify({ page_size: 100, filter: { or: batch.map(id => ({ property: SHORT_ID_PROPERTY, unique_id: { equals: id } })) }, ...(cursor ? { start_cursor: cursor } : {}) }),
      });
      if (!response.ok) throw new Error(`Notion API returned ${response.status}`);
      const result = (await response.json()) as NotionQuery;
      if (result.request_status?.type === "incomplete" || (result.has_more && !result.next_cursor)) throw new Error("Notion query incomplete");
      for (const page of result.results || []) {
        const excerpt = excerptFromPage(page);
        if (excerpt) {
          const id = shareCodeId(excerpt.code);
          if (id !== null) found.set(id, excerpt);
        }
      }
      cursor = result.has_more ? result.next_cursor || undefined : undefined;
    } while (cursor);
  }
  return found;
}

async function loadHighlightList(db: D1Database | undefined, env: ConfiguredBindings, page: number) {
  if (!db) return { rows: [], excerpts: new Map<number, Excerpt>(), resolved: new Set<string>(), hasMore: false };
  const limit = READER_PAGE_SIZE;
  const result = await db
    .prepare("SELECT * FROM highlights ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?")
    .bind(limit + 1, (page - 1) * limit)
    .all<HighlightRow>();
  const rows = result.results.slice(0, limit);
  const excerpts = await fetchHighlightExcerpts(env, [...new Set(rows.map(row => row.excerpt_number))]);
  const resolved = new Set<string>();
  for (const [id, excerpt] of excerpts)
    for (const row of await resolveHighlights(
      excerpt,
      rows.filter(row => row.excerpt_number === id),
    ))
      resolved.add(row.id);
  return { rows, excerpts, resolved, hasMore: result.results.length > limit && page < 999 };
}

async function fetchExcerptByShortId(env: ConfiguredBindings, shortId: number, includeLinks = false): Promise<Excerpt | null> {
  const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ page_size: 1, filter: { property: SHORT_ID_PROPERTY, unique_id: { equals: shortId } } }),
  });
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);
  const page = ((await response.json()) as NotionQuery).results?.[0];
  const excerpt = page ? excerptFromPage(page) : null;
  if (excerpt && includeLinks) {
    const properties = page?.properties;
    excerpt.readerMarkdown = {
      body: textProperty(properties, excerpt.chinese ? "正文" : "正文翻译", true),
      original: excerpt.chinese ? "" : textProperty(properties, "正文", true),
      terms: textProperty(properties, "专有名词与术语", true),
    };
  }
  return excerpt;
}

function einkParagraphTexts(translation: string, pageId: string): string[] {
  // Existing translations contain literal <br /> separators. Interpret only
  // attribute-free line breaks, Notion file images, and http(s) <img> tags;
  // all other markup remains escaped text.
  // Captions are not displayed, so exclude them before processing quotes and paragraphs.
  const withoutCaptions = translation.replace(IMAGE_TAG, (match, blockId: string, fileId: string) => {
    if (!NOTION_PAGE_ID.test(pageId) || !NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) return match;
    return match.replace(/>[\s\S]*<\/image>$/i, "></image>");
  });
  const text = withoutCaptions
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .trim();
  const paragraphs: string[] = [];
  let lines: string[] = [];
  let fence: { character: string; length: number } | null = null;
  for (const line of text.split("\n")) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      const run = marker[1]!;
      if (!fence) fence = { character: run[0]!, length: run.length };
      else if (run[0] === fence.character && run.length >= fence.length && /^\s*$/.test(line.slice(marker[0].length))) fence = null;
    }
    if (!fence && !marker && !line.trim()) {
      if (lines.length) paragraphs.push(lines.join("\n"));
      lines = [];
    } else lines.push(line);
  }
  if (lines.length) paragraphs.push(lines.join("\n"));
  return paragraphs;
}

function readerParagraphs(translation: string, pageId: string, imageBaseUrl: string): ReaderParagraph[] {
  if (!translation) return [];
  let start = 0;
  // Use the same paragraph boundaries for display and Jev candidate selection.
  return einkParagraphTexts(translation, pageId).map(paragraph => {
    const replacements: Array<{ index: number; length: number; image: string }> = [];
    for (const match of paragraph.matchAll(IMAGE_TAG)) {
      const blockId = match[1];
      const fileId = match[2];
      if (!NOTION_PAGE_ID.test(pageId) || !NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) continue;
      // Caption text inside <image>...</image> is ignored; only the file reference is used.
      replacements.push({
        index: match.index ?? 0,
        length: match[0].length,
        image: `${imageBaseUrl}/${pageId}/${blockId}`,
      });
    }
    for (const match of paragraph.matchAll(HTML_IMG)) {
      const href = externalUrl(match[1] || match[2]);
      if (!href) continue;
      replacements.push({
        index: match.index ?? 0,
        length: match[0].length,
        image: href,
      });
    }
    replacements.sort((a, b) => a.index - b.index);

    const parts: ReaderParagraph["parts"] = [];
    let offset = 0;
    for (const replacement of replacements) {
      if (replacement.index < offset) continue;
      parts.push({ text: paragraph.slice(offset, replacement.index) }, { image: replacement.image });
      offset = replacement.index + replacement.length;
    }
    parts.push({ text: paragraph.slice(offset) });
    function plain(nodes: MarkdownNode[]): string {
      return nodes.map(node => (node.type === "text" ? node.text : node.tag === "br" ? "\n" : plain(node.children))).join("");
    }
    function formatNodes(nodes: MarkdownNode[], code = false): void {
      for (const node of nodes) {
        if (node.type === "text") {
          if (!code) node.text = formatText(node.text);
        } else formatNodes(node.children, code || node.tag === "code" || node.tag === "pre");
      }
    }
    for (const part of parts)
      if ("text" in part) {
        part.markdown = explanationMarkdown(part.text, true);
        formatNodes(part.markdown);
        part.text = plain(part.markdown);
      }
    const quote = parts.map(part => ("text" in part ? part.text : "")).join("");
    const end = start + canonicalText(quote).length;
    const result = { parts, quote, start, end };
    start = end;
    return result;
  });
}

function preserveReaderText(part: Extract<ReaderParagraph["parts"][number], { text: string }>, original: string): boolean {
  if (part.text === original) return true;
  if (canonicalText(part.text) !== canonicalText(original)) return false;
  const paragraph = part.markdown?.[0];
  if (part.markdown?.length !== 1 || paragraph?.type !== "element" || paragraph.tag !== "p") return false;

  // Pangu formats text nodes separately. Keep its original spacing around the new anchor.
  const positions = Array.from(original.matchAll(/\S/g), match => match.index);
  const children: MarkdownNode[] = [];
  let offset = 0;
  let cursor = 0;
  for (const node of paragraph.children) {
    const label = node.type === "text" ? node : node.tag === "a" && node.href && node.children.length === 1 ? node.children[0] : undefined;
    if (label?.type !== "text") return false;
    const length = canonicalText(label.text).length;
    if (!length) continue;
    const start = positions[offset]!;
    offset += length;
    const end = positions[offset - 1]! + 1;
    if (node.type === "text") children.push({ type: "text", text: original.slice(cursor, end) });
    else {
      if (cursor < start) children.push({ type: "text", text: original.slice(cursor, start) });
      children.push({ ...node, children: [{ type: "text", text: original.slice(start, end) }] });
    }
    cursor = end;
  }
  if (cursor < original.length) children.push({ type: "text", text: original.slice(cursor) });
  paragraph.children = children;
  part.text = original;
  return true;
}

async function appendNotionPage(response: Response, pages: NotionPage[]): Promise<string | null | undefined> {
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);
  const data = (await response.json()) as NotionQuery;
  if (data.request_status?.type === "incomplete") throw new Error("Notion query result is incomplete");
  pages.push(...(data.results ?? []));
  const cursor = data.has_more ? data.next_cursor : null;
  if (data.has_more && !cursor) throw new Error("Notion returned an incomplete page without a cursor");
  return cursor;
}

async function fetchPages(env: ConfiguredBindings, filter?: object): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  let cursor: string | null | undefined;

  do {
    const response = await fetch(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.NOTION_TOKEN}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        page_size: FEED_ITEM_LIMIT - pages.length,
        sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
        ...(filter ? { filter } : {}),
        ...(cursor ? { start_cursor: cursor } : {}),
      }),
    });

    cursor = await appendNotionPage(response, pages);
  } while (cursor && pages.length < FEED_ITEM_LIMIT);

  return pages.slice(0, FEED_ITEM_LIMIT);
}

async function fetchNotionJson(url: string, init: RequestInit): Promise<Response> {
  let attempt = 0;
  while (true) {
    const response = await fetch(url, init);
    if (response.status !== 429 || attempt >= 4) return response;
    const retryAfter = Number(response.headers.get("Retry-After") ?? "");
    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
    await new Promise(resolve => setTimeout(resolve, delayMs));
    attempt += 1;
  }
}

export function viewQueryFilter(view: NotionView): object | undefined {
  // Notion ANDs the saved filter with each column quick filter. One clause stays unwrapped.
  const quick = Object.entries(view.quick_filters ?? {}).flatMap(([property, condition]) => {
    if (!condition || typeof condition !== "object" || Array.isArray(condition)) return [];
    if (Object.keys(condition).length === 0) return [];
    return [{ ...(condition as Record<string, unknown>), property }];
  });
  const parts = [...(view.filter ? [view.filter] : []), ...quick];
  if (parts.length <= 1) return parts[0];
  return { and: parts };
}

async function fetchExcerptPages(env: ConfiguredBindings, viewId: string, category: ReadCategory = "all", limit = FEED_ITEM_LIMIT): Promise<NotionPage[]> {
  // Read the saved view filter, quick filters, and sort, then query the data source for full pages.
  // This follows the Notion view without N+1 page fetches (which hit rate limits).
  const headers = {
    Authorization: `Bearer ${env.NOTION_TOKEN}`,
    "Notion-Version": NOTION_VERSION,
  };
  const viewResponse = await fetchNotionJson(`https://api.notion.com/v1/views/${encodeURIComponent(viewId)}`, { headers });
  if (!viewResponse.ok) throw new Error(`Notion API returned ${viewResponse.status}`);
  const view = (await viewResponse.json()) as NotionView;
  const dataSourceId = view.data_source_id ?? env.NOTION_DATA_SOURCE_ID;
  if (!dataSourceId) throw new Error("Notion view is missing a data source");

  const pages: NotionPage[] = [];
  const viewFilter = viewQueryFilter(view);
  const selectedFilter = categoryFilter(category);
  const filter = viewFilter && selectedFilter ? { and: [...("and" in viewFilter && Array.isArray(viewFilter.and) ? viewFilter.and : [viewFilter]), selectedFilter] } : (viewFilter ?? selectedFilter);
  let cursor: string | null | undefined;
  do {
    const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(dataSourceId)}/query`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        page_size: Math.min(100, limit - pages.length),
        // Favorites are ordered by the most recently edited page, regardless of the view's saved sort.
        ...(category === "favorites" ? { sorts: [{ timestamp: "last_edited_time", direction: "descending" }] } : view.sorts?.length ? { sorts: view.sorts } : {}),
        ...(filter ? { filter } : {}),
        ...(cursor ? { start_cursor: cursor } : {}),
      }),
    });
    cursor = await appendNotionPage(response, pages);
  } while (cursor && pages.length < limit);

  return pages.slice(0, limit);
}

async function searchExcerptPages(env: ConfiguredBindings, query: string, startCursor?: string, limit = SEARCH_PAGE_SIZE): Promise<{ items: ReaderItem[]; hasMore: boolean; nextCursor: string | null }> {
  const filter = excerptSearchFilter(query);
  if (!filter) return { items: [], hasMore: false, nextCursor: null };
  const headers = {
    Authorization: `Bearer ${env.NOTION_TOKEN}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };
  const items: ReaderItem[] = [];
  let cursor: string | null | undefined = startCursor;
  let batches = 0;

  do {
    const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        page_size: Math.min(100, limit - items.length),
        sorts: [{ timestamp: "created_time", direction: "descending" }],
        filter,
        ...(cursor ? { start_cursor: cursor } : {}),
      }),
    });
    const pages: NotionPage[] = [];
    cursor = await appendNotionPage(response, pages);
    for (const page of pages) {
      const excerpt = excerptFromPage(page);
      if (excerpt) items.push(readerItem(excerpt));
    }
    batches += 1;
  } while (cursor && items.length < limit && batches < SEARCH_MAX_BATCHES);

  return {
    items,
    hasMore: Boolean(cursor),
    nextCursor: cursor ?? null,
  };
}

function coverIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/book\/p\/([^/]+)$/);
  return match?.[1] && NOTION_PAGE_ID.test(match[1]) ? match[1] : null;
}

async function fetchCover(env: ConfiguredBindings, pageId: string): Promise<Response | null> {
  const response = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`,
      "Notion-Version": NOTION_VERSION,
    },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);

  const imageUrl = coverFileUrl((await response.json()) as NotionPage);
  if (!imageUrl) return null;
  return fetchImage(imageUrl);
}

// Raster formats only: SVG can run scripts on this origin when a proxy URL is opened directly.
const PROXIED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

async function fetchImage(imageUrl: string): Promise<Response> {
  const image = await fetch(imageUrl);
  if (!image.ok) throw new Error(`Cover image returned ${image.status}`);
  const contentType = image.headers.get("Content-Type") ?? "";
  const mediaType = contentType.split(";")[0]!.trim().toLowerCase();
  if (!PROXIED_IMAGE_TYPES.has(mediaType)) throw new Error("Cover image has an unexpected content type");
  return new Response(image.body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function fetchExcerptImage(env: ConfiguredBindings, pageId: string, blockId: string): Promise<Response | null> {
  const headers = { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": NOTION_VERSION };
  const pageResponse = await fetch(`https://api.notion.com/v1/pages/${pageId}`, { headers });
  if (pageResponse.status === 404) return null;
  if (!pageResponse.ok) throw new Error(`Notion API returned ${pageResponse.status}`);
  const page = (await pageResponse.json()) as NotionPage;
  if (page.parent?.type !== "data_source_id" || page.parent.data_source_id !== env.NOTION_DATA_SOURCE_ID) return null;
  const original = textProperty(page.properties, "正文");
  const translation = textProperty(page.properties, "正文翻译");
  const bodies = usesOriginalContent(page.properties) ? [original] : translation ? [translation, original] : [];
  const referenced = bodies.some(body => Array.from(body.matchAll(IMAGE_TAG)).some(match => match[1]?.toLowerCase() === blockId.toLowerCase() && NOTION_PAGE_ID.test(match[2] ?? "")));
  if (!referenced) return null;
  const blockResponse = await fetch(`https://api.notion.com/v1/blocks/${blockId}`, { headers });
  if (blockResponse.status === 404) return null;
  if (!blockResponse.ok) throw new Error(`Notion API returned ${blockResponse.status}`);
  const block = (await blockResponse.json()) as {
    type?: string;
    parent?: { type?: string; page_id?: string };
    image?: { type?: string; file?: { url?: string } };
  };
  if (block.type !== "image" || block.parent?.type !== "page_id" || block.parent.page_id !== pageId || block.image?.type !== "file") return null;
  const imageUrl = externalUrl(block.image.file?.url);
  return imageUrl ? fetchImage(imageUrl) : null;
}

function readerItem(excerpt: Excerpt): ReaderItem {
  return {
    code: excerpt.code,
    title: formatText(excerpt.title),
    titleLang: excerpt.titleLang,
    source: formatText(excerpt.sourceTitle),
    author: formatText(excerpt.author),
  };
}

function publicArticleSummary(excerpt: Excerpt, origin: string): PublicArticleSummary {
  return {
    code: excerpt.code,
    title: formatText(excerpt.title),
    titleLang: excerpt.titleLang,
    originalTitle: formatText(excerpt.originalTitle),
    originalLang: excerpt.originalLang,
    source: formatText(excerpt.sourceTitle),
    author: formatText(excerpt.author),
    publisher: formatText(excerpt.publisher),
    chapter: formatText(excerpt.chapter),
    publishedDate: excerpt.publishedDate || null,
    originalUrl: excerpt.originalUrl,
    shareUrl: new URL(`${SHORT_SHARE_PREFIX}/${excerpt.code}`, origin).toString(),
  };
}

function publicFavoriteItem(excerpt: Excerpt, origin: string): PublicFavoriteItem {
  return {
    ...publicArticleSummary(excerpt, origin),
    updatedAt: excerpt.updatedAt,
  };
}

type PublicHighlightRow = {
  id: string;
  excerpt_number: number;
  field: "original" | "translation" | "terms";
  quote: string;
  created_at: string;
};

function isFavoriteCheckboxClause(clause: unknown): boolean {
  if (!clause || typeof clause !== "object" || Array.isArray(clause)) return false;
  const record = clause as { property?: unknown; checkbox?: { equals?: unknown } };
  return record.property === "已收藏" && record.checkbox?.equals === true;
}

function favoritesPublicFilter(view: NotionView): object {
  const guard = { property: "已收藏", checkbox: { equals: true } };
  const viewFilter = viewQueryFilter(view);
  if (!viewFilter) return guard;
  if (isFavoriteCheckboxClause(viewFilter)) return viewFilter;
  if ("and" in viewFilter && Array.isArray(viewFilter.and)) {
    return viewFilter.and.some(isFavoriteCheckboxClause) ? viewFilter : { and: [...viewFilter.and, guard] };
  }
  return { and: [viewFilter, guard] };
}

async function isNotionCursorValidationError(response: Response): Promise<boolean> {
  const body = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
  if (!body || (body.code !== "validation_error" && body.code !== "invalid_request")) return false;
  return typeof body.message === "string" && /start_cursor/i.test(body.message);
}

async function fetchPublicFavorites(env: ConfiguredBindings, viewId: string, origin: string, limit: number, startCursor?: string): Promise<{ ok: true; items: PublicFavoriteItem[]; nextNotionCursor: string | null } | { ok: false; invalidCursor: true }> {
  const headers = {
    Authorization: `Bearer ${env.NOTION_TOKEN}`,
    "Notion-Version": NOTION_VERSION,
  };
  const viewResponse = await fetchNotionJson(`https://api.notion.com/v1/views/${encodeURIComponent(viewId)}`, { headers });
  if (!viewResponse.ok) throw new Error(`Notion API returned ${viewResponse.status}`);
  const view = (await viewResponse.json()) as NotionView;
  const dataSourceId = view.data_source_id ?? env.NOTION_DATA_SOURCE_ID;
  if (!dataSourceId) throw new Error("Notion view is missing a data source");

  const filter = favoritesPublicFilter(view);
  const items: PublicFavoriteItem[] = [];
  let cursor: string | null | undefined = startCursor;
  let batches = 0;

  do {
    const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(dataSourceId)}/query`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        page_size: Math.min(100, limit - items.length),
        sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
        filter,
        ...(cursor ? { start_cursor: cursor } : {}),
      }),
    });
    if (response.status === 400 && startCursor && batches === 0) {
      if (await isNotionCursorValidationError(response)) return { ok: false, invalidCursor: true };
      throw new Error("Notion API returned 400");
    }
    const pages: NotionPage[] = [];
    cursor = await appendNotionPage(response, pages);
    if (cursor && !isValidNotionCursor(cursor)) throw new Error("Notion returned an invalid cursor");
    for (const page of pages) {
      const excerpt = excerptFromPage(page);
      if (excerpt) items.push(publicFavoriteItem(excerpt, origin));
    }
    batches += 1;
  } while (cursor && items.length < limit && batches < SEARCH_MAX_BATCHES);

  return { ok: true, items, nextNotionCursor: cursor ?? null };
}

async function fetchPublicHighlights(db: D1Database, env: ConfiguredBindings, origin: string, limit: number, cursor: HighlightsCursorPayload | null): Promise<{ items: PublicHighlightItem[]; nextCursorPayload: HighlightsCursorPayload | null }> {
  const result = cursor
    ? await db
        .prepare("SELECT id, excerpt_number, field, quote, created_at FROM highlights WHERE (created_at, id) < (?1, ?2) ORDER BY created_at DESC, id DESC LIMIT ?3")
        .bind(cursor.t, cursor.i, limit + 1)
        .all<PublicHighlightRow>()
    : await db
        .prepare("SELECT id, excerpt_number, field, quote, created_at FROM highlights ORDER BY created_at DESC, id DESC LIMIT ?1")
        .bind(limit + 1)
        .all<PublicHighlightRow>();

  const hasMore = result.results.length > limit;
  const rows = result.results.slice(0, limit);
  const excerptIds = [...new Set(rows.map(row => row.excerpt_number))];
  const excerpts = excerptIds.length ? await fetchHighlightExcerpts(env, excerptIds) : new Map<number, Excerpt>();

  const items: PublicHighlightItem[] = rows.map(row => {
    const code = shareCode(row.excerpt_number);
    const excerpt = excerpts.get(row.excerpt_number);
    return {
      id: row.id,
      code,
      field: row.field,
      quote: row.quote,
      createdAt: row.created_at,
      shareUrl: new URL(`${SHORT_SHARE_PREFIX}/${code}`, origin).toString(),
      article: excerpt ? publicArticleSummary(excerpt, origin) : null,
    };
  });

  const last = hasMore ? rows[rows.length - 1] : undefined;
  return {
    items,
    nextCursorPayload: last ? { t: last.created_at, i: last.id } : null,
  };
}

function readerResponse(data: ReaderList | ReaderArticle | ReaderSearchResult, method: string, cacheable: boolean): Response {
  return new Response(method === "HEAD" ? null : JSON.stringify(data), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheable ? "public, max-age=300, must-revalidate" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function highlightRanges(data: URLSearchParams): Array<{ start: number; end: number; quote: string }> {
  const rangesJson = data.get("ranges");
  let ranges: Array<{ start: number; end: number; quote: string }>;
  if (rangesJson !== null) {
    try {
      ranges = JSON.parse(rangesJson);
    } catch {
      throw highlightError("选区无效。", 400);
    }
    if (!Array.isArray(ranges) || !ranges.length || ranges.length > 1500) throw highlightError("选区无效。", 400);
  } else {
    const start = data.get("start") || "";
    const end = data.get("end") || "";
    if (!/^(0|[1-9]\d{0,8})$/.test(start) || !/^(0|[1-9]\d{0,8})$/.test(end)) throw highlightError("选区无效。", 400);
    ranges = [{ start: Number(start), end: Number(end), quote: data.get("quote") || "" }];
  }
  let previousEnd = 0,
    selectedLength = 0;
  for (const [index, range] of ranges.entries()) {
    if (!range || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || typeof range.quote !== "string" || range.end <= range.start || range.end > 999999999 || (index === 0 ? range.start < previousEnd : range.start <= previousEnd)) throw highlightError("选区无效。", 400);
    const clean = canonicalText(range.quote);
    if (clean.length !== range.end - range.start || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(clean)) throw highlightError("选区无效。", 400);
    selectedLength += clean.length;
    if (selectedLength > 1500) throw highlightError("选区无效。", 400);
    previousEnd = range.end;
  }
  return ranges;
}

async function saveHighlights(db: D1Database, excerptNumber: number, pageId: string, field: string, text: string, ranges: Array<{ start: number; end: number; quote: string }>, onCommitted?: () => void): Promise<ResolvedHighlight[]> {
  const hash = await hashText(text);
  const createdAt = new Date().toISOString();
  const json = JSON.stringify(
    ranges.map(range => ({
      id: crypto.randomUUID(),
      start: range.start,
      end: range.end,
      quote: Array.from(range.quote).length <= 1500 ? range.quote : canonicalText(range.quote),
      prefix: text.slice(Math.max(0, range.start - 32), range.start),
      suffix: text.slice(range.end, range.end + 32),
    })),
  );
  const insertResult = await db
    .prepare(`INSERT OR IGNORE INTO highlights (id,excerpt_number,excerpt_page_id,field,start,"end",quote,prefix,suffix,body_hash,created_at)
    SELECT json_extract(r.value,'$.id'), ?1, ?2, ?3, json_extract(r.value,'$.start'), json_extract(r.value,'$.end'),
      json_extract(r.value,'$.quote'), json_extract(r.value,'$.prefix'), json_extract(r.value,'$.suffix'), ?4, ?5
    FROM json_each(?6) r
    WHERE (SELECT count(*) FROM highlights WHERE excerpt_number=?1)
      + (SELECT count(*) FROM json_each(?6) n WHERE NOT EXISTS (
        SELECT 1 FROM highlights h WHERE h.excerpt_number=?1 AND h.excerpt_page_id=?2 AND h.field=?3
          AND h.start=json_extract(n.value,'$.start') AND h."end"=json_extract(n.value,'$.end') AND h.body_hash=?4)) <= 200`)
    .bind(excerptNumber, pageId, field, hash, createdAt, json)
    .run();
  if (insertResult.meta?.changes === undefined || insertResult.meta.changes > 0) {
    onCommitted?.();
  }
  const selected = await db
    .prepare(`SELECT id,field,start,"end" FROM highlights
    WHERE excerpt_number=?1 AND excerpt_page_id=?2 AND field=?3 AND body_hash=?4
      AND (start,"end") IN (SELECT json_extract(value,'$.start'), json_extract(value,'$.end') FROM json_each(?5))
    ORDER BY start`)
    .bind(excerptNumber, pageId, field, hash, json)
    .all<ResolvedHighlight>();
  if (selected.results.length < ranges.length) throw highlightError("每篇文章最多保存 200 条划线。", 429);
  return selected.results;
}

const worker = {
  async fetch(request: Request, env: WorkerBindings, ctx?: OpenApiCacheContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === OPEN_API_FAVORITES_PATH || url.pathname === OPEN_API_HIGHLIGHTS_PATH) {
      const parsed = parseOpenApiRequest(request);
      if (!parsed.ok) return parsed.response;
      const scope = url.pathname === OPEN_API_FAVORITES_PATH ? "favorites" : "highlights";
      const secret = env.FAVORITE_SESSION_SECRET;
      const publicOrigin = resolvePublicOrigin(env.PUBLIC_ORIGIN);
      if (!secret || secret.length < 32 || !publicOrigin || !env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) {
        return openApiError(request, "Public API is not configured.", 503);
      }
      if (scope === "favorites" && !env.NOTION_EXCERPTS_FAVORITES_VIEW_ID) {
        return openApiError(request, "Favorites API is not configured.", 503);
      }
      if (scope === "highlights" && !env.HIGHLIGHTS_DB) {
        return openApiError(request, "Highlights API is not configured.", 503);
      }
      const configured = { NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: env.NOTION_EXCERPTS_DATA_SOURCE_ID };
      try {
        if (scope === "favorites") {
          const decoded = parsed.cursor ? await decodeOpenApiCursor(secret, "favorites", parsed.cursor) : null;
          if (parsed.cursor && !decoded) return openApiError(request, "Invalid cursor.", 400);
          if (parsed.canonicalLocation) return openApiCanonicalRedirect(parsed.canonicalLocation);
          const result = await fetchPublicFavorites(configured, env.NOTION_EXCERPTS_FAVORITES_VIEW_ID!, publicOrigin, parsed.limit, decoded?.c);
          if (!result.ok) return openApiError(request, "Invalid or expired cursor.", 400);
          const nextCursor = result.nextNotionCursor ? await encodeOpenApiCursor(secret, "favorites", { c: result.nextNotionCursor }) : null;
          return openApiJsonResponse(request, "favorites", { items: result.items, hasMore: Boolean(nextCursor), nextCursor });
        }
        const decoded = parsed.cursor ? await decodeOpenApiCursor(secret, "highlights", parsed.cursor) : null;
        if (parsed.cursor && !decoded) return openApiError(request, "Invalid cursor.", 400);
        if (parsed.canonicalLocation) return openApiCanonicalRedirect(parsed.canonicalLocation);
        const { items, nextCursorPayload } = await fetchPublicHighlights(env.HIGHLIGHTS_DB!, configured, publicOrigin, parsed.limit, decoded);
        const nextCursor = nextCursorPayload ? await encodeOpenApiCursor(secret, "highlights", nextCursorPayload) : null;
        return openApiJsonResponse(request, "highlights", { items, hasMore: Boolean(nextCursor), nextCursor });
      } catch (error) {
        logger.error("Failed to build public API response", { scope });
        captureException(error);
        console.error(`Failed to build public ${scope} API response`, error);
        return openApiError(request, "Temporarily unavailable, please try again later.", 502);
      }
    }
    const readerApi = /^\/api\/(?:read(?:\/search)?|[rs]\/[0-9A-Za-z]{6})$/.test(url.pathname);
    if (readerApi) url.pathname = url.pathname.slice("/api".length);
    if (url.pathname.startsWith("/read/highlight/")) {
      const code = url.pathname.slice("/read/highlight/".length);
      const id = shareCodeId(code);
      if (id === null) return highlightError("未找到文章。", 404);
      if (!env.HIGHLIGHTS_DB) return highlightError("划线数据库未配置。", 503);
      const db = env.HIGHLIGHTS_DB;
      return favoriteRequest(
        request,
        env,
        code,
        async (_desired, data) => {
          const action = data.get("action") || "";
          if (action === "verify") return { verified: true };
          if (action === "delete") {
            const highlightId = data.get("id") || "";
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(highlightId)) throw highlightError("划线无效。", 400);
            try {
              const result = await db.prepare("DELETE FROM highlights WHERE id=? AND excerpt_number=?").bind(highlightId, id).run();
              const deleted = (result.meta?.changes ?? 0) > 0;
              if (deleted) purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]);
              return { id: highlightId, deleted };
            } catch (error) {
              if (error instanceof Response) throw error;
              throw highlightError("取消划线失败，请稍后再试。", 502);
            }
          }
          const relocating = action === "relocate";
          const relocateId = relocating ? data.get("id") || "" : "";
          if (relocating && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(relocateId)) throw highlightError("划线无效。", 400);
          const field = data.get("field") || "";
          const explaining = action === "explain";
          const matchingOriginal = action === "original";
          if (!/^(original|translation|terms)$/.test(field)) throw highlightError("选区无效。", 400);
          const ranges = highlightRanges(data);
          if (relocating && ranges.length !== 1) throw highlightError("重新定位仅支持单个连续选区。", 400);
          const { start } = ranges[0]!;
          if (!env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) throw highlightError("文章服务未配置。", 503);
          const excerpt = await fetchExcerptByShortId({ NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: env.NOTION_EXCERPTS_DATA_SOURCE_ID }, id);
          if (!excerpt) throw highlightError("未找到文章。", 404);
          const text = bodyText(excerpt, field);
          if (text === null) throw highlightError("划线内容不存在。", 400);
          if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw highlightError("正文已更新，请刷新后重试。", 409);
          if (relocating) {
            const range = ranges[0]!;
            const hash = await hashText(text);
            const quote = Array.from(range.quote).length <= 1500 ? range.quote : canonicalText(range.quote);
            const prefix = text.slice(Math.max(0, range.start - 32), range.start);
            const suffix = text.slice(range.end, range.end + 32);
            try {
              const duplicate = await db.prepare(`SELECT id FROM highlights WHERE excerpt_number=?1 AND excerpt_page_id=?2 AND field=?3 AND start=?4 AND "end"=?5 AND body_hash=?6 AND id!=?7 LIMIT 1`).bind(id, excerpt.id, field, range.start, range.end, hash, relocateId).first<{ id: string }>();
              if (duplicate) throw highlightError("该位置已有相同划线，请直接删除旧划线。", 409);
              const result = await db.prepare(`UPDATE highlights SET excerpt_page_id=?1, field=?2, start=?3, "end"=?4, quote=?5, prefix=?6, suffix=?7, body_hash=?8 WHERE id=?9 AND excerpt_number=?10`).bind(excerpt.id, field, range.start, range.end, quote, prefix, suffix, hash, relocateId, id).run();
              if ((result.meta?.changes ?? 0) === 0) throw highlightError("未找到要更新的划线。", 404);
            } catch (error) {
              if (error instanceof Response) throw error;
              if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
                throw highlightError("该位置已有相同划线，请直接删除旧划线。", 409);
              }
              throw highlightError("更新划线失败，请稍后再试。", 502);
            }
            const highlight: ResolvedHighlight = { id: relocateId, field, start: range.start, end: range.end };
            purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]);
            return { highlight, highlights: [highlight] };
          }
          if (explaining) {
            if (!env.AI302_API_KEY) throw highlightError("解释服务未配置，请设置 AI302_API_KEY。", 503);
            const highlights = data.get("save") === "1" ? await saveHighlights(db, id, excerpt.id, field, text, ranges, () => purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG])) : undefined;
            const contextMode = data.get("context") === "paragraph" ? "paragraph" : data.get("context") === "around" ? "around" : "";
            const context = contextMode ? explainContext(excerpt, field, ranges, contextMode) : "";
            const timeout = AbortSignal.timeout(60000);
            let result: { status?: string; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
            try {
              const response = await fetch("https://api.302.ai/v1/responses", {
                method: "POST",
                headers: { Authorization: `Bearer ${env.AI302_API_KEY}`, "Content-Type": "application/json" },
                body: JSON.stringify({ model: "gpt-6-luna", store: false, reasoning: { effort: "low" }, max_output_tokens: 1500, input: `文章标题：${excerpt.title}${context ? `\n上下文：\n${context}` : ""}\n\n解释一下：${ranges.map(range => range.quote).join("\n")}` }),
                signal: AbortSignal.any([request.signal, timeout]),
              });
              if (!response.ok) {
                const failure = (await response.json().catch(error => {
                  if (error instanceof Error && error.name === "TimeoutError") throw error;
                  return null;
                })) as { error?: { type?: unknown; code?: unknown; err_code?: unknown } } | null;
                if (!request.signal.aborted && timeout.aborted) throw highlightError("解释超时，请重试。", 504);
                const metadata: Record<string, string | number | boolean> = { status: response.status };
                for (const field of ["type", "code", "err_code"] as const) {
                  const value = failure?.error?.[field];
                  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") metadata[field] = value;
                }
                const requestId = response.headers.get("request-id");
                if (requestId) metadata.request_id = requestId;
                logger.error("Explanation API request failed", metadata);
                console.error("Explanation API request failed", metadata);
                throw highlightError("解释服务暂不可用，请稍后再试。", 502);
              }
              result = (await response.json()) as { status?: string; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
            } catch (error) {
              if (error instanceof Response) throw error;
              if (!request.signal.aborted && (timeout.aborted || (error instanceof Error && error.name === "TimeoutError"))) throw highlightError("解释超时，请重试。", 504);
              throw error;
            }
            const explanation = result.output
              ?.flatMap(item => (item.type === "message" ? item.content || [] : []))
              .filter(part => part.type === "output_text" && typeof part.text === "string")
              .map(part => part.text)
              .join("\n")
              .trim();
            if (!explanation || result.status === "incomplete") throw highlightError("未能生成完整解释，请稍后再试。", 502);
            return { explanation, markdown: explanationMarkdown(explanation), ...(highlights ? { highlights } : {}) };
          }
          if (matchingOriginal) {
            const rawScope = data.get("scope");
            const originalScope: OriginalMatchScope = rawScope === "lines" || rawScope === "sentences" ? rawScope : "paragraph";
            if (!env.AI302_API_KEY) throw highlightError("原文匹配服务未配置，请设置 AI302_API_KEY。", 503);
            if (excerpt.chinese || !excerpt.originalBody) throw highlightError("这篇文章没有可匹配的原文。", 400);
            const allCandidates = einkParagraphTexts(excerpt.originalBody, excerpt.id)
              .map(paragraph => paragraph.replace(IMAGE_TAG, " ").replace(HTML_IMG, " ").trim())
              .filter(paragraph => canonicalText(paragraph).length > 0);
            if (!allCandidates.length) throw highlightError("这篇文章没有可匹配的原文。", 400);
            const estimatedIndex = Math.min(allCandidates.length - 1, Math.floor((start / Math.max(text.length, 1)) * allCandidates.length));
            const firstCandidate = Math.max(0, estimatedIndex - JEV_CANDIDATE_RADIUS);
            const lastCandidate = Math.min(allCandidates.length, estimatedIndex + JEV_CANDIDATE_RADIUS + 1);
            const candidates = allCandidates.slice(firstCandidate, lastCandidate);
            const criteria = Object.fromEntries(candidates.map((paragraph, index) => [`p${index}`, Array.from(paragraph).slice(0, JEV_CANDIDATE_TEXT_LIMIT).join("")]));
            const selectedQuote = ranges.map(range => range.quote).join("\n");
            const jevState: Record<string, string> = { title: excerpt.originalTitle || excerpt.title, selected_paragraph: selectedQuote, estimated_source_position: `${estimatedIndex + 1} / ${allCandidates.length}` };
            if (originalScope !== "paragraph") {
              const containingParagraph = readerParagraphs(fieldSource(excerpt, field), excerpt.id, "")
                .filter(paragraph => paragraph.end > paragraph.start)
                .find(paragraph => paragraph.start <= start && start < paragraph.end);
              jevState.selected_paragraph = containingParagraph?.quote.trim() || selectedQuote;
              jevState.selected_excerpt = selectedQuote;
            }
            const timeout = AbortSignal.timeout(30000);
            let result: { answers?: { match?: { type?: string; choice?: string; confidence?: number } } };
            try {
              const response = await fetch("https://api.302.ai/typesafeai/v1/systemone", {
                method: "POST",
                headers: { Authorization: `Bearer ${env.AI302_API_KEY}`, "Content-Type": "application/json" },
                body: JSON.stringify({
                  model: "jev-latest",
                  state: JSON.stringify(jevState),
                  questions: { match: { type: "choice", instructions: "从原文候选段落中，选择与所选译文段落内容最对应的原文。依据语义、实体、细节和段落主旨匹配，不要只按关键词匹配。若都不匹配，也选择最可能的一段。", criteria } },
                }),
                signal: AbortSignal.any([request.signal, timeout]),
              });
              if (!response.ok) {
                const failure = (await response.json().catch(error => {
                  if (error instanceof Error && error.name === "TimeoutError") throw error;
                  return null;
                })) as { error?: { type?: unknown; code?: unknown; err_code?: unknown } } | null;
                if (!request.signal.aborted && timeout.aborted) throw highlightError("原文匹配超时，请重试。", 504);
                const metadata: Record<string, string | number | boolean> = { status: response.status };
                for (const field of ["type", "code", "err_code"] as const) {
                  const value = failure?.error?.[field];
                  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") metadata[field] = value;
                }
                const requestId = response.headers.get("request-id");
                if (requestId) metadata.request_id = requestId;
                logger.error("302.AI Jev request failed", metadata);
                console.error("302.AI Jev request failed", metadata);
                throw highlightError("原文匹配服务暂不可用，请稍后再试。", 502);
              }
              result = (await response.json()) as { answers?: { match?: { type?: string; choice?: string; confidence?: number } } };
            } catch (error) {
              if (error instanceof Response) throw error;
              if (!request.signal.aborted && (timeout.aborted || (error instanceof Error && error.name === "TimeoutError"))) throw highlightError("原文匹配超时，请重试。", 504);
              throw error;
            }
            const answer = result.answers?.match;
            const choice = answer?.type === "choice" ? answer.choice || "" : "";
            const confidence = answer?.confidence;
            const index = /^p(?:0|[1-9]\d{0,2})$/.test(choice) ? Number(choice.slice(1)) : -1;
            if (index < 0 || index >= candidates.length || typeof confidence !== "number") throw highlightError("未能匹配原文段落，请稍后再试。", 502);
            const matchedRaw = candidates[index]!;
            if (originalScope === "paragraph") return { paragraph: matchedRaw, confidence };
            const matchedParagraph = readerParagraphs(matchedRaw, excerpt.id, "").find(paragraph => paragraph.end > paragraph.start);
            const units = matchedParagraph ? resolveOriginalUnits(matchedParagraph, originalScope) : [];
            if (!matchedParagraph || units.length <= 1) return { paragraph: matchedRaw, confidence };
            const refineTimeout = AbortSignal.timeout(30000);
            try {
              const response = await fetch("https://api.302.ai/v1/responses", {
                method: "POST",
                headers: { Authorization: `Bearer ${env.AI302_API_KEY}`, "Content-Type": "application/json" },
                body: JSON.stringify({
                  model: "gpt-6-luna",
                  store: false,
                  reasoning: { effort: "low" },
                  max_output_tokens: 256,
                  input: `选中的译文：\n${selectedQuote}\n\n原文候选片段（按 0 开始编号）：\n${units.map((unit, unitIndex) => `${unitIndex}: ${unit.quote}`).join("\n")}\n\n只返回 JSON {"indices":[...]}，indices 是与选中译文对应的原文片段从 0 开始的下标。译文跨多个片段时可以返回多个下标。`,
                }),
                signal: AbortSignal.any([request.signal, refineTimeout]),
              });
              throwIfClientAborted(request.signal);
              if (!response.ok) {
                const failure = (await response.json().catch(error => {
                  if (request.signal.aborted) throw error;
                  return null;
                })) as { error?: { type?: unknown; code?: unknown; err_code?: unknown } } | null;
                throwIfClientAborted(request.signal);
                const metadata: Record<string, string | number | boolean> = { status: response.status };
                for (const key of ["type", "code", "err_code"] as const) {
                  const value = failure?.error?.[key];
                  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") metadata[key] = value;
                }
                const requestId = response.headers.get("request-id");
                if (requestId) metadata.request_id = requestId;
                logOriginalRefineFailure(metadata);
                return { paragraph: matchedRaw, confidence };
              }
              const refinedResult = (await response.json()) as { output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> } | null;
              throwIfClientAborted(request.signal);
              const refinedText = refinedResult?.output
                ?.flatMap(item => (item.type === "message" ? item.content || [] : []))
                .filter(part => part.type === "output_text" && typeof part.text === "string")
                .map(part => part.text)
                .join("\n")
                .trim();
              const indices = refinedText ? originalFragmentIndices(refinedText, units.length) : null;
              const refined = indices ? formatMatchedOriginalUnits(matchedParagraph, units, indices) : "";
              if (!refined) {
                logOriginalRefineFailure({ reason: indices ? "empty_match" : "invalid_json" });
                return { paragraph: matchedRaw, confidence };
              }
              return { paragraph: refined, confidence };
            } catch (error) {
              if (error instanceof Response) throw error;
              throwIfClientAborted(request.signal);
              const metadata: Record<string, string | number | boolean> = { reason: refineTimeout.aborted || (error instanceof Error && error.name === "TimeoutError") ? "timeout" : "request_failed" };
              if (error instanceof Error && error.name) metadata.name = error.name;
              logOriginalRefineFailure(metadata);
              return { paragraph: matchedRaw, confidence };
            }
          }
          const highlights = await saveHighlights(db, id, excerpt.id, field, text, ranges, () => purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]));
          return data.get("ranges") === null ? { highlight: highlights[0], highlights } : { highlights };
        },
        einkDocument,
        { maxBytes: 65536, errorMessage: "请求失败，请稍后再试。" },
      );
    }
    if (url.pathname.startsWith("/read/add-later/")) {
      const code = url.pathname.slice("/read/add-later/".length);
      const shortId = shareCodeId(code);
      if (shortId === null) return new Response("Not found", { status: 404 });
      return favoriteRequest(
        request,
        env,
        code,
        async () => {
          if (!env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) throw new Error("Notion is not configured");
          const excerpt = await fetchExcerptByShortId({ NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: env.NOTION_EXCERPTS_DATA_SOURCE_ID }, shortId);
          if (!excerpt) return false;
          await addInstapaper(env, excerpt.originalUrl || new URL(`/s/${code}`, url.origin).toString(), excerpt.originalTitle || excerpt.title);
          return { added: true };
        },
        einkDocument,
        { errorMessage: "加入待读失败，请稍后再试。" },
      );
    }
    if (url.pathname.startsWith("/read/favorite/")) {
      const code = url.pathname.slice("/read/favorite/".length);
      const shortId = shareCodeId(code);
      if (shortId === null) return new Response("Not found", { status: 404 });
      return favoriteRequest(
        request,
        env,
        code,
        async desired => {
          if (!env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) throw new Error("Notion is not configured");
          const excerpt = await fetchExcerptByShortId({ NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: env.NOTION_EXCERPTS_DATA_SOURCE_ID }, shortId);
          if (!excerpt || !NOTION_PAGE_ID.test(excerpt.id)) return false;
          const response = await fetchNotionJson(`https://api.notion.com/v1/pages/${encodeURIComponent(excerpt.id)}`, {
            method: "PATCH",
            headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
            body: JSON.stringify({ properties: { 已收藏: { checkbox: desired } } }),
          });
          if (!response.ok) throw new Error(`Notion returned ${response.status}`);
          purgeOpenApiCache(ctx, [OPEN_API_FAVORITES_TAG]);
          return true;
        },
        einkDocument,
      );
    }
    if (url.pathname === "/read/later.xml") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return instapaperFeed(request, env);
    }
    const category = readCategory(url.searchParams.get("tab") ?? url.searchParams.get("category"));
    const page = readPage(url.searchParams.get("page"));
    const coverId = coverIdFromPath(url.pathname);
    const isBookFeed = url.pathname === BOOK_FEED_PATH;
    const isExcerptFeed = url.pathname === READ_FEED_PATH;
    const isEinkList = readerApi && url.pathname === READ_LIST_PATH;
    const isEinkSearch = readerApi && url.pathname === READ_SEARCH_PATH;
    const detailShortId = readerApi ? pathCodeId(url.pathname, READ_DETAIL_PREFIX) : null;
    const shortId = detailShortId ?? (readerApi ? pathCodeId(url.pathname, SHORT_SHARE_PREFIX) : null);
    const imageMatch = url.pathname.match(/^\/read\/p\/([^/]+)\/([^/]+)$/);
    const imageIds = imageMatch && NOTION_PAGE_ID.test(imageMatch[1] ?? "") && NOTION_PAGE_ID.test(imageMatch[2] ?? "") ? [imageMatch[1]!, imageMatch[2]!] : null;
    const usesExcerpts = isExcerptFeed || isEinkList || isEinkSearch || shortId !== null || Boolean(imageIds);
    if (!isBookFeed && !usesExcerpts && !coverId) {
      return readerApi ? highlightError("未找到文章。", 404) : new Response("Not found", { status: 404 });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const notionToken = env.NOTION_TOKEN;
    const dataSourceId = usesExcerpts ? env.NOTION_EXCERPTS_DATA_SOURCE_ID : env.NOTION_DATA_SOURCE_ID;
    const useFavoritesView = (isEinkList || detailShortId !== null) && category === "favorites";
    const excerptsViewId = useFavoritesView ? env.NOTION_EXCERPTS_FAVORITES_VIEW_ID : env.NOTION_EXCERPTS_VIEW_ID;
    const needsView = isExcerptFeed || (isEinkList && category !== "highlights");
    if (!notionToken || !dataSourceId || (needsView && !excerptsViewId)) {
      return readerApi ? highlightError("阅读服务未配置。", 503) : new Response("Feed is not configured", { status: 503 });
    }
    const configured = { NOTION_TOKEN: notionToken, NOTION_DATA_SOURCE_ID: dataSourceId };

    try {
      if (imageIds) {
        const image = await fetchExcerptImage(configured, imageIds[0]!, imageIds[1]!);
        if (!image) return new Response("Not found", { status: 404 });
        return request.method === "HEAD" ? new Response(null, { status: image.status, headers: image.headers }) : image;
      }
      if (coverId) {
        const cover = await fetchCover(configured, coverId);
        if (!cover) return new Response("Not found", { status: 404 });
        return request.method === "HEAD" ? new Response(null, { status: cover.status, headers: cover.headers }) : cover;
      }

      const bypassCache = url.searchParams.has("_") || (request.headers.get("Cache-Control")?.toLowerCase().includes("no-cache") ?? false);
      if (shortId !== null) {
        const showNavigation = detailShortId !== null;
        const excerptPromise = fetchExcerptByShortId(configured, shortId, true);
        const highlightPromise =
          env.HIGHLIGHTS_DB && showNavigation
            ? Promise.resolve()
                .then(() => env.HIGHLIGHTS_DB!.prepare("SELECT * FROM highlights WHERE excerpt_number=? ORDER BY created_at, id").bind(shortId).all<HighlightRow>())
                .then(r => r.results)
                .catch(error => {
                  captureException(error);
                  console.error("Failed to load highlights", error);
                  return [] as HighlightRow[];
                })
            : Promise.resolve([] as HighlightRow[]);
        const [excerpt, highlightRows] = await Promise.all([excerptPromise, highlightPromise]);
        // Cache misses too, so probing unused codes does not reach Notion on every request.
        if (!excerpt) return readerApi ? highlightError("未找到文章。", 404) : new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
        const highlights = showNavigation ? await resolveHighlights(excerpt, highlightRows) : [];
        const resolvedIds = new Set(highlights.map(mark => mark.id));
        const unlocatedHighlights: UnlocatedHighlight[] = showNavigation ? highlightRows.filter(row => !resolvedIds.has(row.id)).map(row => ({ id: row.id, field: row.field, quote: row.quote })) : [];
        const paragraphs = (text: string, markdown: string | undefined) => {
          const plain = readerParagraphs(text, excerpt.id, READ_ASSET_PREFIX);
          if (!markdown || markdown === text) return plain;
          const linked = readerParagraphs(markdown, excerpt.id, READ_ASSET_PREFIX);
          if (linked.length !== plain.length) return plain;
          // A run inside code or an existing Markdown link may be parsed as literal Markdown.
          return plain.map((paragraph, index) => {
            const candidate = linked[index]!;
            const sameParts =
              paragraph.parts.length === candidate.parts.length &&
              paragraph.parts.every((part, partIndex) => {
                const other = candidate.parts[partIndex]!;
                return "image" in part ? "image" in other && other.image === part.image : "text" in other && preserveReaderText(other, part.text);
              });
            return sameParts ? { ...paragraph, parts: candidate.parts } : paragraph;
          });
        };
        return readerResponse(
          {
            item: readerItem(excerpt),
            lang: excerpt.lang,
            originalLang: excerpt.originalLang,
            originalTitle: formatText(excerpt.originalTitle),
            originalUrl: excerpt.originalUrl,
            publisher: formatText(excerpt.publisher),
            chapter: formatText(excerpt.chapter),
            date: excerpt.publishedDate,
            field: excerpt.chinese ? "original" : "translation",
            body: paragraphs(excerpt.body, excerpt.readerMarkdown?.body),
            original: showNavigation && !excerpt.chinese ? paragraphs(excerpt.originalBody ?? "", excerpt.readerMarkdown?.original) : [],
            terms: showNavigation ? paragraphs(excerpt.terms, excerpt.readerMarkdown?.terms) : [],
            actions: showNavigation
              ? {
                  favorite: Boolean(excerpt.favorite),
                  notionUrl: excerpt.link,
                  highlightsEnabled: Boolean(env.HIGHLIGHTS_DB),
                  highlights,
                  unlocatedHighlights,
                }
              : null,
          },
          request.method,
          !bypassCache,
        );
      }

      if (isEinkSearch) {
        const query = normalizeSearchQuery(url.searchParams.get("q"));
        const rawCursor = url.searchParams.get("cursor")?.trim() ?? "";
        if (rawCursor && !SEARCH_CURSOR.test(rawCursor)) return highlightError("搜索参数无效。", 400);
        if (!query) return readerResponse({ query: "", items: [], hasMore: false, nextCursor: null }, request.method, false);
        const result = await searchExcerptPages(configured, query, rawCursor || undefined);
        return readerResponse({ query, ...result }, request.method, false);
      }

      if (isEinkList && category === "highlights") {
        const { rows, excerpts, resolved, hasMore } = await loadHighlightList(env.HIGHLIGHTS_DB, configured, page);
        return readerResponse(
          {
            kind: "highlights",
            hasMore,
            available: Boolean(env.HIGHLIGHTS_DB),
            items: rows.map(row => {
              const excerpt = excerpts.get(row.excerpt_number);
              return { id: row.id, code: shareCode(row.excerpt_number), field: row.field, quote: row.quote, located: resolved.has(row.id), article: excerpt ? readerItem(excerpt) : null };
            }),
          },
          request.method,
          false,
        );
      }
      if (isEinkList) {
        const limit = page * READER_PAGE_SIZE;
        const pages = await fetchExcerptPages(configured, excerptsViewId!, category, limit + 1);
        const excerpts = pages
          .slice(0, limit)
          .map(excerptFromPage)
          .filter((item): item is Excerpt => item !== null);
        return readerResponse(
          {
            kind: "articles",
            items: excerpts.map(readerItem),
            hasMore: pages.length > limit && page < 999,
          },
          request.method,
          category !== "favorites" && !bypassCache,
        );
      }

      const feedUrl = `${url.origin}${url.pathname}`;
      const feed = isExcerptFeed
        ? renderExcerptFeed(
            (await fetchExcerptPages(configured, excerptsViewId!)).map(excerptFromPage).filter((item): item is Excerpt => item !== null),
            feedUrl,
          )
        : renderFeed(
            (await fetchPages(configured)).map(bookFromPage).filter((item): item is Book => item !== null),
            feedUrl,
          );
      return new Response(request.method === "HEAD" ? null : feed, {
        headers: {
          "Content-Type": "application/rss+xml; charset=utf-8",
          // Cache for five minutes, but never serve an expired feed if Notion fails.
          "Cache-Control": "public, max-age=300, must-revalidate",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      logger.error("Failed to build RSS or reader response");
      captureException(error);
      console.error(coverId || imageIds ? "Failed to load image" : isEinkList || isEinkSearch || shortId !== null ? "Failed to build e-ink page" : "Failed to build book RSS", error);
      if (readerApi) return highlightError(isEinkSearch ? "搜索失败，请稍后重试。" : "暂时无法读取，请稍后重试。", 502);
      return new Response(coverId || imageIds ? "Image temporarily unavailable" : isEinkList || shortId !== null ? "Page temporarily unavailable" : "Feed temporarily unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  },
};

export default worker;
