import { captureException } from "@sentry/core";
import type { ReaderField, ResolvedHighlight } from "../reader/data.ts";
import { canonicalText, hashText, resolveAnchor } from "../reader/highlight-anchor.ts";
import type { NotionSource } from "./bindings.ts";
import type { Excerpt } from "./content.ts";
import { fetchHighlightExcerpts } from "./notion.ts";
import { OPEN_API_HIGHLIGHTS_TAG, purgeOpenApiCache, type OpenApiCacheContext } from "./open-api.ts";
import { bodyText } from "./paragraphs.ts";
import { readerError } from "./responses.ts";
import type { ArticleSelection } from "./selection.ts";

type HighlightRow = {
  id: string;
  excerpt_number: number;
  excerpt_page_id: string;
  field: ReaderField;
  start: number;
  end: number;
  quote: string;
  prefix: string;
  suffix: string;
  body_hash: string;
  created_at: string;
};

export async function resolveHighlights(excerpt: Excerpt, rows: HighlightRow[]): Promise<ResolvedHighlight[]> {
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

export async function loadHighlightList(db: D1Database | undefined, env: NotionSource, page: number, limit: number) {
  if (!db) return { rows: [], excerpts: new Map<number, Excerpt>(), resolved: new Set<string>(), hasMore: false };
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

export async function articleHighlights(db: D1Database | undefined, shortId: number): Promise<HighlightRow[]> {
  if (!db) return [];
  try {
    const result = await db.prepare("SELECT * FROM highlights WHERE excerpt_number=? ORDER BY created_at, id").bind(shortId).all<HighlightRow>();
    return result.results;
  } catch (error) {
    captureException(error);
    console.error("Failed to load highlights", error);
    return [];
  }
}

export function highlightId(data: URLSearchParams) {
  const id = data.get("id") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw readerError("划线无效。", 400);
  return id;
}

export async function deleteHighlight(db: D1Database, id: number, highlightId: string, ctx?: OpenApiCacheContext) {
  try {
    const result = await db.prepare("DELETE FROM highlights WHERE id=? AND excerpt_number=?").bind(highlightId, id).run();
    const deleted = (result.meta?.changes ?? 0) > 0;
    if (deleted) purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]);
    return { id: highlightId, deleted };
  } catch (error) {
    if (error instanceof Response) throw error;
    throw readerError("取消划线失败，请稍后再试。", 502);
  }
}

export async function relocateHighlight(db: D1Database, { id, excerpt, field, text, ranges }: ArticleSelection, relocateId: string, ctx?: OpenApiCacheContext) {
  const range = ranges[0]!;
  const hash = await hashText(text);
  const quote = Array.from(range.quote).length <= 1500 ? range.quote : canonicalText(range.quote);
  const prefix = text.slice(Math.max(0, range.start - 32), range.start);
  const suffix = text.slice(range.end, range.end + 32);
  try {
    const duplicate = await db.prepare(`SELECT id FROM highlights WHERE excerpt_number=?1 AND excerpt_page_id=?2 AND field=?3 AND start=?4 AND "end"=?5 AND body_hash=?6 AND id!=?7 LIMIT 1`).bind(id, excerpt.id, field, range.start, range.end, hash, relocateId).first<{ id: string }>();
    if (duplicate) throw readerError("该位置已有相同划线，请直接删除旧划线。", 409);
    const result = await db.prepare(`UPDATE highlights SET excerpt_page_id=?1, field=?2, start=?3, "end"=?4, quote=?5, prefix=?6, suffix=?7, body_hash=?8 WHERE id=?9 AND excerpt_number=?10`).bind(excerpt.id, field, range.start, range.end, quote, prefix, suffix, hash, relocateId, id).run();
    if ((result.meta?.changes ?? 0) === 0) throw readerError("未找到要更新的划线。", 404);
  } catch (error) {
    if (error instanceof Response) throw error;
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw readerError("该位置已有相同划线，请直接删除旧划线。", 409);
    }
    throw readerError("更新划线失败，请稍后再试。", 502);
  }
  const highlight: ResolvedHighlight = { id: relocateId, field, start: range.start, end: range.end };
  purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]);
  return { highlight, highlights: [highlight] };
}

export async function saveHighlights(db: D1Database, { id: excerptNumber, excerpt, field, text, ranges }: ArticleSelection, ctx?: OpenApiCacheContext): Promise<ResolvedHighlight[]> {
  const pageId = excerpt.id;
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
    purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG]);
  }
  const selected = await db
    .prepare(`SELECT id,field,start,"end" FROM highlights
    WHERE excerpt_number=?1 AND excerpt_page_id=?2 AND field=?3 AND body_hash=?4
      AND (start,"end") IN (SELECT json_extract(value,'$.start'), json_extract(value,'$.end') FROM json_each(?5))
    ORDER BY start`)
    .bind(excerptNumber, pageId, field, hash, json)
    .all<ResolvedHighlight>();
  if (selected.results.length < ranges.length) throw readerError("每篇文章最多保存 200 条划线。", 429);
  return selected.results;
}
