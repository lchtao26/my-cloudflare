import { captureException } from "@sentry/core";
import { readForm } from "./access.ts";
import { wordContexts } from "./word-context.ts";
import type { ArticleSelection } from "./selection.ts";
import type { SavedWord, WordContext } from "../reader/wordbook.ts";
import type { WorkerBindings } from "./bindings.ts";
import { decodeOpenApiCursor, encodeOpenApiCursor, OPEN_API_WORDBOOK_TAG, purgeOpenApiCache, resolvePublicOrigin, type HighlightsCursorPayload, type OpenApiCacheContext } from "./open-api.ts";
import { readerError } from "./responses.ts";
import { shareCode, shareUrl } from "./share-code.ts";

type WordRow = Omit<SavedWord, "code" | "shareUrl" | "contexts"> & { excerpt_number: number };

type ContextRow = Omit<WordContext, "code" | "shareUrl"> & { word_id: string; excerpt_number: number };

export async function wordbookPage(db: D1Database, origin: string, secret: string, limit: number, cursor: HighlightsCursorPayload | null, search = "") {
  const filters: string[] = [];
  const values: string[] = [];
  if (cursor) {
    filters.push("(updated_at, id) < (?, ?)");
    values.push(cursor.t, cursor.i);
  }
  if (search) {
    filters.push(`(instr(lower(head || char(10) || word || char(10) || reading || char(10) || head_reading ||
        char(10) || gloss || char(10) || sentence || char(10) || meaning), lower(?)) > 0
      OR EXISTS (
        SELECT 1 FROM wordbook_contexts c WHERE c.word_id = wordbook.id
        AND instr(lower(c.sentence || char(10) || json_extract(c.details,'$.before') || char(10) || json_extract(c.details,'$.after') ||
          char(10) || json_extract(c.details,'$.title') || char(10) || json_extract(c.details,'$.author') ||
          char(10) || json_extract(c.details,'$.source') || char(10) || json_extract(c.details,'$.chapter')), lower(?)) > 0
      ))`);
    values.push(search, search);
  }
  const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
  const { results } = await db
    .prepare(`SELECT id, excerpt_number, field, lang, head, word, reading, head_reading AS headReading, pos, gloss, sentence AS text, meaning, created_at AS createdAt, updated_at AS updatedAt
    FROM wordbook ${where} ORDER BY updated_at DESC, id DESC LIMIT ?`)
    .bind(...values, limit + 1)
    .all<WordRow>();
  function source(excerpt: number) {
    const code = shareCode(excerpt);
    return { code, shareUrl: shareUrl(origin, code) };
  }
  const items: SavedWord[] = results.slice(0, limit).map(({ excerpt_number, ...row }) => ({ ...row, ...source(excerpt_number), contexts: [] }));
  if (items.length) {
    const words = new Map(items.map(item => [item.id, item]));
    const contexts = await db
      .prepare(`SELECT id, word_id, excerpt_number, field, position, sentence AS text, created_at AS createdAt,
        json_extract(details,'$.word') AS word, json_extract(details,'$.offset') AS offset,
        json_extract(details,'$.before') AS before, json_extract(details,'$.after') AS after,
        json_extract(details,'$.title') AS title, json_extract(details,'$.author') AS author,
        json_extract(details,'$.source') AS source, json_extract(details,'$.chapter') AS chapter
      FROM wordbook_contexts WHERE word_id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC,id DESC`)
      .bind(JSON.stringify([...words.keys()]))
      .all<ContextRow>();
    for (const { word_id, excerpt_number, ...row } of contexts.results) {
      const context = { ...row, ...source(excerpt_number) };
      if (context.position === null) {
        const start = context.text.indexOf(context.word);
        context.offset = start >= 0 && start === context.text.lastIndexOf(context.word) ? start : null;
      }
      words.get(word_id)!.contexts.push(context);
    }
  }
  const last = results.length > limit ? items[limit - 1] : undefined;
  const nextCursor = last ? await encodeOpenApiCursor(secret, "wordbook", { t: last.updatedAt, i: last.id }) : null;
  return { items, hasMore: !!nextCursor, nextCursor };
}

export async function readWordbook(request: Request, env: WorkerBindings) {
  if (request.method !== "POST") return readerError("请求方式无效。", 405);
  if (request.headers.get("Origin") !== new URL(request.url).origin) return readerError("请求无效。", 403);
  const db = env.HIGHLIGHTS_DB;
  const secret = env.FAVORITE_SESSION_SECRET;
  const origin = resolvePublicOrigin(env.PUBLIC_ORIGIN);
  if (!db || !secret || secret.length < 32 || !origin) return readerError("生词本暂不可用。", 503);
  const data = await readForm(request, 32768);
  if (!data) return readerError("查询无效。", 400);
  const headers = { "Cache-Control": "no-store" };
  try {
    const search = (data.get("q") || "").trim();
    const token = data.get("cursor");
    const cursor = token ? await decodeOpenApiCursor(secret, "wordbook", token) : null;
    if (search.length > 200 || (token && !cursor)) return readerError("查询无效。", 400);
    return Response.json(await wordbookPage(db, origin, secret, 20, cursor, search), { headers });
  } catch (error) {
    captureException(error);
    return readerError("生词本读取失败，请重试。", 502);
  }
}

export async function saveWord(db: D1Database, selection: ArticleSelection, ctx?: OpenApiCacheContext) {
  const { id, field } = selection;
  const payload = JSON.stringify(wordContexts(selection));
  const now = new Date().toISOString();
  // One atomic batch for all selected ranges. The uniqueness constraints also cover concurrent retries.
  const [, inserted, words] = await db.batch<{ id: string }>([
    db
      .prepare(`INSERT INTO wordbook (id,word_key,excerpt_number,field,lang,head,word,reading,head_reading,pos,gloss,sentence,meaning,created_at,updated_at)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.key'),?,?,json_extract(value,'$.lang'),json_extract(value,'$.head'),json_extract(value,'$.word'),
      '','','','',json_extract(value,'$.text'),'',?,? FROM json_each(?) WHERE 1 ON CONFLICT(word_key) DO NOTHING`)
      .bind(id, field, now, now, payload),
    db
      .prepare(`INSERT INTO wordbook_contexts (id,word_id,excerpt_number,field,position,sentence,details,created_at)
      SELECT json_extract(j.value,'$.id'),w.id,?,?,json_extract(j.value,'$.position'),json_extract(j.value,'$.text'),json_extract(j.value,'$.details'),?
      FROM json_each(?) j JOIN wordbook w ON w.word_key = json_extract(j.value,'$.key') WHERE 1
      ON CONFLICT(word_id,excerpt_number,field,position,sentence) DO NOTHING RETURNING id`)
      .bind(id, field, now, payload),
    db.prepare(`SELECT DISTINCT w.id FROM json_each(?) j JOIN wordbook w ON w.word_key=json_extract(j.value,'$.key')`).bind(payload),
  ]);
  // D1 meta.changes includes the trigger that updates the parent word.
  const added = inserted.results.length;
  if (added) purgeOpenApiCache(ctx, [OPEN_API_WORDBOOK_TAG]);
  return { saved: true, added, wordIds: words.results.map(row => row.id) };
}

export async function deleteWord(db: D1Database, id: number, wordId: string, ctx?: OpenApiCacheContext) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(wordId)) throw readerError("词条无效。", 400);
  const result = await db.prepare("DELETE FROM wordbook WHERE id=? AND excerpt_number=?").bind(wordId, id).run();
  if (result.meta.changes) purgeOpenApiCache(ctx, [OPEN_API_WORDBOOK_TAG]);
  return { deleted: !!result.meta.changes };
}
