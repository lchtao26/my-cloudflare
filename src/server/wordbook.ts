import { captureException } from "@sentry/core";
import { readForm } from "../reader/favorite.ts";
import { studySentences } from "../reader/study.ts";
import { wordKey, type SavedWord } from "../reader/wordbook.ts";
import type { WorkerBindings } from "./bindings.ts";
import { decodeOpenApiCursor, encodeOpenApiCursor, OPEN_API_WORDBOOK_TAG, purgeOpenApiCache, resolvePublicOrigin, type HighlightsCursorPayload, type OpenApiCacheContext } from "./open-api.ts";
import { readerError } from "./responses.ts";
import { shareCode, shareUrl } from "./share-code.ts";

type WordRow = Omit<SavedWord, "code" | "shareUrl"> & { excerpt_number: number };

export async function wordbookPage(db: D1Database, origin: string, secret: string, limit: number, cursor: HighlightsCursorPayload | null, search = "") {
  const filters: string[] = [];
  const values: string[] = [];
  if (cursor) {
    filters.push("(created_at, id) < (?, ?)");
    values.push(cursor.t, cursor.i);
  }
  if (search) {
    filters.push("instr(lower(head || char(10) || word || char(10) || reading || char(10) || head_reading || char(10) || gloss || char(10) || sentence || char(10) || meaning), lower(?)) > 0");
    values.push(search);
  }
  const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
  const { results } = await db
    .prepare(`SELECT id, excerpt_number, field, lang, head, word, reading, head_reading AS headReading, pos, gloss, sentence AS text, meaning, created_at AS createdAt
    FROM wordbook ${where} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .bind(...values, limit + 1)
    .all<WordRow>();
  const items = results.slice(0, limit).map(({ excerpt_number, ...row }) => {
    const code = shareCode(excerpt_number);
    return { ...row, code, shareUrl: shareUrl(origin, code) };
  });
  const last = results.length > limit ? items[limit - 1] : undefined;
  const nextCursor = last ? await encodeOpenApiCursor(secret, "wordbook", { t: last.createdAt, i: last.id }) : null;
  return { items, hasMore: !!nextCursor, nextCursor };
}

export async function readWordbook(request: Request, env: WorkerBindings) {
  if (request.method !== "POST") return readerError("请求方式无效。", 405);
  if (request.headers.get("Origin") !== new URL(request.url).origin) return readerError("请求无效。", 403);
  const db = env.HIGHLIGHTS_DB;
  const secret = env.FAVORITE_SESSION_SECRET;
  const origin = resolvePublicOrigin(env.PUBLIC_ORIGIN);
  if (!db || !secret || secret.length < 32 || !origin) return readerError("单词本暂不可用。", 503);
  const data = await readForm(request, 32768);
  if (!data) return readerError("查询无效。", 400);
  const keys = data.getAll("key");
  const headers = { "Cache-Control": "no-store" };
  try {
    if (keys.length) {
      if (keys.length > 50) return readerError("查询无效。", 400);
      const { results } = await db.prepare("SELECT word_key FROM wordbook WHERE word_key IN (SELECT value FROM json_each(?))").bind(JSON.stringify(keys)).all<{ word_key: string }>();
      return Response.json(
        results.map(row => row.word_key),
        { headers },
      );
    }
    const search = (data.get("q") || "").trim();
    const token = data.get("cursor");
    const cursor = token ? await decodeOpenApiCursor(secret, "wordbook", token) : null;
    if (search.length > 200 || (token && !cursor)) return readerError("查询无效。", 400);
    return Response.json(await wordbookPage(db, origin, secret, 20, cursor, search), { headers });
  } catch (error) {
    captureException(error);
    return readerError("单词本读取失败，请重试。", 502);
  }
}

export async function saveWord(db: D1Database, id: number, field: string, data: URLSearchParams, quote: string, ctx?: OpenApiCacheContext) {
  const value = (name: string, max: number, optional = false) => {
    const text = (data.get(name) || "").trim();
    if ((!text && !optional) || text.length > max || data.getAll(name).length > 1 || text.includes("\0")) throw readerError("词条无效。", 400);
    return text;
  };
  const lang = value("lang", 3);
  const head = value("head", 512);
  const word = value("word", 512);
  const sentence = value("sentence", 4);
  const text = studySentences(quote)[Number(sentence)];
  if (!/^[a-z]{2,3}$/.test(lang) || !/^(0|[1-9]\d*)$/.test(sentence) || !text || !text.includes(word)) throw readerError("词条与原句不匹配。", 400);
  const result = await db
    .prepare(`INSERT INTO wordbook (id,word_key,excerpt_number,field,lang,head,word,reading,head_reading,pos,gloss,sentence,meaning,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(word_key) DO NOTHING`)
    .bind(crypto.randomUUID(), wordKey(lang, head), id, field, lang, head, word, value("reading", 1024), value("headReading", 1024, true), value("pos", 80), value("gloss", 1000), text, value("meaning", 4000), new Date().toISOString())
    .run();
  if (result.meta.changes) purgeOpenApiCache(ctx, [OPEN_API_WORDBOOK_TAG]);
  return { saved: true };
}

export async function deleteWord(db: D1Database, id: number, wordId: string, ctx?: OpenApiCacheContext) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(wordId)) throw readerError("词条无效。", 400);
  const result = await db.prepare("DELETE FROM wordbook WHERE id=? AND excerpt_number=?").bind(wordId, id).run();
  if (result.meta.changes) purgeOpenApiCache(ctx, [OPEN_API_WORDBOOK_TAG]);
  return { deleted: !!result.meta.changes };
}
