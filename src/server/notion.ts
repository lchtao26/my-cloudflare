import type { ReadCategory } from "../reader/data.ts";
import type { NotionSource } from "./bindings.ts";
import { excerptFromPage, linkedExcerptFromPage, SHORT_ID_PROPERTY, type Excerpt, type NotionPage } from "./content.ts";
import { shareCodeId } from "./share-code.ts";

const NOTION_VERSION = "2026-03-11";

const FEED_ITEM_LIMIT = 30;

const SEARCH_PAGE_SIZE = 20;
const SEARCH_MAX_LENGTH = 200;
const SEARCH_MAX_TERMS = 5;
export const SEARCH_MAX_BATCHES = 5;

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

function searchTerms(query: string) {
  const terms: string[] = [];
  for (const part of normalizeSearchQuery(query).split(/\s+/)) {
    if (!part || terms.includes(part)) continue;
    terms.push(part);
    if (terms.length >= SEARCH_MAX_TERMS) break;
  }
  return terms;
}

// Keep the search response small. Add context only for a match the byline and title do not explain.
export function searchSnippet(excerpt: Excerpt, query: string) {
  const visible = [excerpt.title, excerpt.author, excerpt.sourceTitle].join(" ").toLowerCase();
  const missing = searchTerms(query)
    .map(term => term.toLowerCase())
    .filter(term => !visible.includes(term));
  if (!missing.length) return;
  for (const text of [excerpt.originalTitle, excerpt.chapter, excerpt.publisher, excerpt.body, excerpt.originalBody, excerpt.terms]) {
    if (!text) continue;
    const lower = text.toLowerCase();
    for (const term of missing) {
      const at = lower.indexOf(term);
      if (at < 0) continue;
      let start = Math.max(0, at - 12);
      let end = Math.min(text.length, at + Math.min(term.length, 36) + 16);
      if (start && /[\uDC00-\uDFFF]/.test(text[start]!)) start--;
      if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end]!)) end++;
      return (start ? "…" : "") + text.slice(start, end).replace(/\s+/g, " ").trim() + (end < text.length ? "…" : "");
    }
  }
}

export function excerptSearchFilter(query: string): object | null {
  const terms = searchTerms(query);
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

export type NotionView = {
  object?: string;
  id?: string;
  name?: string;
  data_source_id?: string;
  filter?: object | null;
  sorts?: object[] | null;
  quick_filters?: Record<string, object> | null;
};

type NotionQuery = {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
  request_status?: { type?: string };
};

export async function fetchNotionJson(url: string, init: RequestInit): Promise<Response> {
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

export function notionHeaders(env: NotionSource) {
  return { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": NOTION_VERSION };
}

export async function fetchView(env: NotionSource, viewId: string) {
  const headers = notionHeaders(env);
  const viewResponse = await fetchNotionJson(`https://api.notion.com/v1/views/${encodeURIComponent(viewId)}`, { headers });
  if (!viewResponse.ok) throw new Error(`Notion API returned ${viewResponse.status}`);
  const view = (await viewResponse.json()) as NotionView;
  const dataSourceId = view.data_source_id ?? env.NOTION_DATA_SOURCE_ID;
  if (!dataSourceId) throw new Error("Notion view is missing a data source");
  return { view, dataSourceId, headers };
}

export async function appendNotionPage(response: Response, pages: NotionPage[]): Promise<string | null | undefined> {
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);
  const data = (await response.json()) as NotionQuery;
  if (data.request_status?.type === "incomplete") throw new Error("Notion query result is incomplete");
  pages.push(...(data.results ?? []));
  const cursor = data.has_more ? data.next_cursor : null;
  if (data.has_more && !cursor) throw new Error("Notion returned an incomplete page without a cursor");
  return cursor;
}

export async function fetchBookPages(env: NotionSource): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  let cursor: string | null | undefined;

  do {
    const response = await fetch(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
      method: "POST",
      headers: {
        ...notionHeaders(env),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        page_size: FEED_ITEM_LIMIT - pages.length,
        sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
        ...(cursor ? { start_cursor: cursor } : {}),
      }),
    });

    cursor = await appendNotionPage(response, pages);
  } while (cursor && pages.length < FEED_ITEM_LIMIT);

  return pages.slice(0, FEED_ITEM_LIMIT);
}

export async function fetchExcerptPages(env: NotionSource, viewId: string, category: ReadCategory = "all", limit = FEED_ITEM_LIMIT): Promise<NotionPage[]> {
  // Read the saved view filter, quick filters, and sort, then query the data source for full pages.
  // This follows the Notion view without N+1 page fetches (which hit rate limits).
  const { view, dataSourceId, headers } = await fetchView(env, viewId);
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

export async function searchExcerptPages(env: NotionSource, query: string, startCursor?: string, limit = SEARCH_PAGE_SIZE): Promise<{ items: Excerpt[]; hasMore: boolean; nextCursor: string | null }> {
  const filter = excerptSearchFilter(query);
  if (!filter) return { items: [], hasMore: false, nextCursor: null };
  const headers = {
    ...notionHeaders(env),
    "Content-Type": "application/json",
  };
  const items: Excerpt[] = [];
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
      if (excerpt) items.push(excerpt);
    }
    batches += 1;
  } while (cursor && items.length < limit && batches < SEARCH_MAX_BATCHES);

  return {
    items,
    hasMore: Boolean(cursor),
    nextCursor: cursor ?? null,
  };
}

export async function fetchExcerptByShortId(env: NotionSource, shortId: number, includeLinks = false): Promise<Excerpt | null> {
  const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
    method: "POST",
    headers: {
      ...notionHeaders(env),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ page_size: 1, filter: { property: SHORT_ID_PROPERTY, unique_id: { equals: shortId } } }),
  });
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);
  const page = ((await response.json()) as NotionQuery).results?.[0];
  if (!page) return null;
  return includeLinks ? linkedExcerptFromPage(page) : excerptFromPage(page);
}

export async function fetchHighlightExcerpts(env: NotionSource, ids: number[]): Promise<Map<number, Excerpt>> {
  const found = new Map<number, Excerpt>();
  for (let offset = 0; offset < ids.length; offset += 50) {
    const batch = ids.slice(offset, offset + 50);
    let cursor: string | undefined;
    do {
      const response = await fetchNotionJson(`https://api.notion.com/v1/data_sources/${encodeURIComponent(env.NOTION_DATA_SOURCE_ID)}/query`, {
        method: "POST",
        headers: { ...notionHeaders(env), "Content-Type": "application/json" },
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
