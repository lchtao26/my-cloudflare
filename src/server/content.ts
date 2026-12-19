import { formatText } from "../format-text.ts";
import type { ReaderItem } from "../reader/data.ts";
import { shareCode, SHORT_ID_LIMIT } from "./share-code.ts";

export const NOTION_PAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Notion ID property whose auto-increment number becomes the detail and share code.
export const SHORT_ID_PROPERTY = "ID";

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

export type NotionPage = {
  id?: string;
  parent?: { type?: string; data_source_id?: string };
  url?: string | null;
  last_edited_time?: string;
  created_time?: string;
  properties?: Record<string, NotionProperty | undefined>;
};

export type Excerpt = {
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

export function textProperty(properties: NotionPage["properties"], name: string, includeLinks = false): string {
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
export function usesOriginalContent(properties: NotionPage["properties"]): boolean {
  return selectProperty(properties, "原文语言") === "中文";
}

/** Source language is also needed for original titles alongside Chinese translations. */
function excerptOriginalLang(properties: NotionPage["properties"]): string {
  const language = selectProperty(properties, "原文语言");
  if (language === "日文") return "ja";
  if (language === "英文") return "en";
  return "zh-CN";
}

export function externalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export function coverFileUrl(page: NotionPage): string | null {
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

export function excerptFromPage(page: NotionPage): Excerpt | null {
  const properties = page.properties;
  const chinese = usesOriginalContent(properties);
  const body = chinese ? textProperty(properties, "正文") : textProperty(properties, "正文翻译");
  const link = externalUrl(page.url);
  const uniqueId = properties?.[SHORT_ID_PROPERTY];
  const shortId = uniqueId?.type === "unique_id" ? uniqueId.unique_id?.number : null;
  const validShortId = typeof shortId === "number" && Number.isInteger(shortId) && shortId > 0 && shortId < SHORT_ID_LIMIT;
  if (!link || !page.id || !body || !validShortId) return null;
  const originalTitle = textProperty(properties, "标题");
  const translatedTitle = chinese ? "" : textProperty(properties, "标题翻译");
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
    originalBody: chinese ? "" : textProperty(properties, "正文"),
    chinese,
    lang: chinese ? originalLang : "zh-CN",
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

export function linkedExcerptFromPage(page: NotionPage): Excerpt | null {
  const excerpt = excerptFromPage(page);
  if (!excerpt) return null;
  const properties = page.properties;
  excerpt.readerMarkdown = {
    body: textProperty(properties, excerpt.chinese ? "正文" : "正文翻译", true),
    original: excerpt.chinese ? "" : textProperty(properties, "正文", true),
    terms: textProperty(properties, "专有名词与术语", true),
  };
  return excerpt;
}

export function readerItem(excerpt: Excerpt): ReaderItem {
  return {
    code: excerpt.code,
    title: formatText(excerpt.title),
    titleLang: excerpt.titleLang,
    source: formatText(excerpt.sourceTitle),
    author: formatText(excerpt.author),
  };
}

// Stop a caption at the next image so a standalone opening tag cannot consume it.
export const IMAGE_TAG = /<image\s+source="notion-file-block:\/\/([0-9a-f-]{36})\/([0-9a-f-]{36})(?:\?[^"<>]*)?"\s*(?:\/>|>(?:((?:(?!<image\b)[\s\S])*?)<\/image>)?)/gi;

export const HTML_IMG = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;
