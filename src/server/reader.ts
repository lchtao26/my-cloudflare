import { readerAccess } from "./access.ts";
import { formatText } from "../format-text.ts";
import { readCategory, readPage, type UnlocatedHighlight } from "../reader/data.ts";
import { notionSource, type NotionSource, type WorkerBindings } from "./bindings.ts";
import { excerptFromPage, readerItem } from "./content.ts";
import { articleHighlights, loadHighlightList, resolveHighlights } from "./highlights.ts";
import { fetchExcerptByShortId, fetchExcerptPages, normalizeSearchQuery, searchExcerptPages, searchSnippet } from "./notion.ts";
import { articleParagraphs } from "./paragraphs.ts";
import { readerError, readerResponse } from "./responses.ts";
import { shareCode } from "./share-code.ts";

const READER_PAGE_SIZE = 10;

const SEARCH_CURSOR = /^[\x21-\x7e]{1,1024}$/;

export type ReaderRoute = { kind: "list" } | { kind: "search" } | { kind: "article" | "share"; id: number };

async function readArticle(request: Request, env: WorkerBindings, configured: NotionSource, shortId: number, showNavigation: boolean, bypassCache: boolean) {
  const signedIn = showNavigation && (await readerAccess(request, env))?.hasSession === true;
  const [excerpt, highlightRows] = await Promise.all([fetchExcerptByShortId(configured, shortId, true), articleHighlights(signedIn ? env.HIGHLIGHTS_DB : undefined, shortId)]);
  if (!excerpt) return readerError("未找到文章。", 404);
  const highlights = showNavigation ? await resolveHighlights(excerpt, highlightRows) : [];
  const resolvedIds = new Set(highlights.map(mark => mark.id));
  const unlocatedHighlights: UnlocatedHighlight[] = showNavigation ? highlightRows.filter(row => !resolvedIds.has(row.id)).map(row => ({ id: row.id, field: row.field, quote: row.quote })) : [];
  const paragraphs = (text: string, markdown?: string) => articleParagraphs(excerpt.id, text, markdown);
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
            favorite: signedIn && Boolean(excerpt.favorite),
            notionUrl: signedIn ? excerpt.link : "",
            highlightsEnabled: Boolean(env.HIGHLIGHTS_DB),
            highlights,
            unlocatedHighlights,
          }
        : null,
    },
    request.method,
    !showNavigation && !bypassCache,
  );
}

async function readList(request: Request, url: URL, env: WorkerBindings, configured: NotionSource, bypassCache: boolean) {
  const category = readCategory(url.searchParams.get("tab") ?? url.searchParams.get("category"));
  if (category === "favorites" || category === "highlights") {
    const access = await readerAccess(request, env);
    if (!access) return readerError("登录暂不可用。", 503);
    if (!access.hasSession) return readerError("登录后查看阅读记录。", 401);
  }
  const page = readPage(url.searchParams.get("page"));
  if (category === "highlights") {
    const { rows, excerpts, resolved, hasMore } = await loadHighlightList(env.HIGHLIGHTS_DB, configured, page, READER_PAGE_SIZE);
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
  const viewId = category === "favorites" ? env.NOTION_EXCERPTS_FAVORITES_VIEW_ID : env.NOTION_EXCERPTS_VIEW_ID;
  if (!viewId) return readerError("阅读服务未配置。", 503);
  const limit = page * READER_PAGE_SIZE;
  const pages = await fetchExcerptPages(configured, viewId, category, limit + 1);
  const excerpts = pages
    .slice(0, limit)
    .map(excerptFromPage)
    .filter(item => item !== null);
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

export async function readerRequest(request: Request, url: URL, env: WorkerBindings, route: ReaderRoute) {
  const configured = notionSource(env, "excerpts");
  if (!configured) return readerError("阅读服务未配置。", 503);
  const bypassCache = url.searchParams.has("_") || (request.headers.get("Cache-Control")?.toLowerCase().includes("no-cache") ?? false);
  switch (route.kind) {
    case "list":
      return readList(request, url, env, configured, bypassCache);
    case "article":
    case "share":
      return readArticle(request, env, configured, route.id, route.kind === "article", bypassCache);
    case "search": {
      const query = normalizeSearchQuery(url.searchParams.get("q"));
      const rawCursor = url.searchParams.get("cursor")?.trim() ?? "";
      if (rawCursor && !SEARCH_CURSOR.test(rawCursor)) return readerError("搜索参数无效。", 400);
      if (!query) return readerResponse({ query: "", items: [], hasMore: false, nextCursor: null }, request.method, false);
      const result = await searchExcerptPages(configured, query, rawCursor || undefined);
      return readerResponse({ query, ...result, items: result.items.map(excerpt => ({ ...readerItem(excerpt), snippet: searchSnippet(excerpt, query) })) }, request.method, false);
    }
  }
}
