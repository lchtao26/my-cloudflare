import { formatText } from "../format-text.ts";
import type { NotionSource } from "./bindings.ts";
import { excerptFromPage, type Excerpt, type NotionPage } from "./content.ts";
import { appendNotionPage, fetchHighlightExcerpts, fetchNotionJson, fetchView, SEARCH_MAX_BATCHES, viewQueryFilter, type NotionView } from "./notion.ts";
import { isValidNotionCursor, type HighlightsCursorPayload, type PublicArticleSummary, type PublicFavoriteItem, type PublicHighlightItem } from "./open-api.ts";
import { shareCode, shareUrl } from "./share-code.ts";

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
    shareUrl: shareUrl(origin, excerpt.code),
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

export async function fetchPublicFavorites(env: NotionSource, viewId: string, origin: string, limit: number, startCursor?: string): Promise<{ ok: true; items: PublicFavoriteItem[]; nextNotionCursor: string | null } | { ok: false; invalidCursor: true }> {
  const { view, dataSourceId, headers } = await fetchView(env, viewId);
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

export async function fetchPublicHighlights(db: D1Database, env: NotionSource, origin: string, limit: number, cursor: HighlightsCursorPayload | null): Promise<{ items: PublicHighlightItem[]; nextCursorPayload: HighlightsCursorPayload | null }> {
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
      shareUrl: shareUrl(origin, code),
      article: excerpt ? publicArticleSummary(excerpt, origin) : null,
    };
  });

  const last = hasMore ? rows[rows.length - 1] : undefined;
  return {
    items,
    nextCursorPayload: last ? { t: last.created_at, i: last.id } : null,
  };
}
