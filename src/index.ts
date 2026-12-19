import { captureException, logger } from "@sentry/core";
import { formatText } from "./format-text.ts";
import { isReaderAiProvider, type ReaderAiProvider } from "./reader/ai-provider.ts";
import { DirectError, readAiResult, readerAiRequest, readProviderError, selectionRanges, studyDetailTarget, type ReaderAiRequest, type ReaderDirectConfig } from "./reader/ai.ts";
import { readCategory, readPage, type ResolvedHighlight, type UnlocatedHighlight } from "./reader/data.ts";
import { checkAbort, EXPLANATION_STREAM_TYPE, InvalidExplanationStream, isReaderAiAction, type ExplanationFrame } from "./reader/explanation-stream.ts";
import { favoriteRequest, isReadAuthorized } from "./reader/favorite.ts";
import { canonicalText, hashText, resolveAnchor } from "./reader/highlight-anchor.ts";
import { publicWordbookPath } from "./reader/wordbook.ts";
import { fetchCover, fetchExcerptImage } from "./server/assets.ts";
import { notionSource, type NotionSource, type WorkerBindings } from "./server/bindings.ts";
import { bookFromPage, excerptFromPage, NOTION_PAGE_ID, readerItem, type Book, type Excerpt } from "./server/content.ts";
import { READ_DETAIL_PREFIX, renderExcerptFeed, renderFeed } from "./server/feeds.ts";
import { einkDocument } from "./server/html.ts";
import { addInstapaper, instapaperFeed } from "./server/instapaper.ts";
import { fetchBookPages, fetchExcerptByShortId, fetchExcerptPages, fetchHighlightExcerpts, fetchNotionJson, normalizeSearchQuery, NOTION_VERSION, searchExcerptPages } from "./server/notion.ts";
import {
  decodeOpenApiCursor,
  encodeOpenApiCursor,
  OPEN_API_FAVORITES_PATH,
  OPEN_API_FAVORITES_TAG,
  OPEN_API_HIGHLIGHTS_PATH,
  OPEN_API_HIGHLIGHTS_TAG,
  OPEN_API_WORDBOOK_TAG,
  openApiCanonicalRedirect,
  openApiError,
  openApiJsonResponse,
  parseOpenApiRequest,
  purgeOpenApiCache,
  resolvePublicOrigin,
  type OpenApiCacheContext,
} from "./server/open-api.ts";
import { articleParagraphs, bodyText, explainContext } from "./server/paragraphs.ts";
import { fetchPublicFavorites, fetchPublicHighlights } from "./server/public-collections.ts";
import { readerError, readerResponse } from "./server/responses.ts";
import { shareCode, shareCodeId } from "./server/share-code.ts";
import { readWordbook, saveWord, wordbookPage } from "./server/wordbook.ts";

const BOOK_FEED_PATH = "/book.xml";

const READ_LIST_PATH = "/read";
const READ_SEARCH_PATH = "/read/search";

const READ_FEED_PATH = "/read.xml";

const READER_PAGE_SIZE = 10;

const SEARCH_CURSOR = /^[\x21-\x7e]{1,1024}$/;

function pathCodeId(path: string, prefix: string): number | null {
  if (!path.startsWith(`${prefix}/`)) return null;
  return shareCodeId(path.slice(prefix.length + 1));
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

const AI302_DOMESTIC = "https://api.302ai.cn";
const AI302_GLOBAL = "https://api.302.ai";

type ReaderProxy = { origin: typeof AI302_DOMESTIC | typeof AI302_GLOBAL; apiKey: string };
type ReaderAiRoute = { kind: "proxy"; config: ReaderProxy } | { kind: "direct"; config: ReaderDirectConfig };

function readerAiRoute(env: WorkerBindings, provider: ReaderAiProvider | null, wantsDirect: boolean): ReaderAiRoute | undefined {
  const openaiKey = env.OPENAI_API_KEY?.trim();
  const ai302Key = env.AI302_API_KEY?.trim();
  if (ai302Key === openaiKey) return;
  if (provider === "openai") {
    if (wantsDirect && openaiKey) return { kind: "direct", config: { kind: "openai", apiKey: openaiKey } };
  } else if (ai302Key) {
    return { kind: "proxy", config: { origin: provider === "ai302" ? AI302_DOMESTIC : AI302_GLOBAL, apiKey: ai302Key } };
  }
}

async function proxyAi(proxy: ReaderProxy, request: ReaderAiRequest, signal: AbortSignal, onDelta?: (delta: string) => void) {
  const timeout = AbortSignal.timeout(request.timeout);
  const upstreamSignal = AbortSignal.any([signal, timeout]);
  try {
    checkAbort(signal);
    const response = await fetch(proxy.origin + "/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${proxy.apiKey}`, "Content-Type": "application/json", "User-Agent": "Reader/1.0", Accept: onDelta ? "text/event-stream" : "application/json" },
      body: JSON.stringify(onDelta ? { ...request.body, stream: true } : request.body),
      signal: upstreamSignal,
      redirect: "manual",
    });
    if (!response.ok) {
      const failure = await readProviderError(response, upstreamSignal, `${request.label}服务暂不可用，请稍后再试。`);
      const metadata = { status: failure.status, reason: failure.message };
      logger.error("Explanation API request failed", metadata);
      console.error("Explanation API request failed", metadata);
      throw failure;
    }
    return await readAiResult(response, request, upstreamSignal, onDelta);
  } catch (error) {
    checkAbort(signal);
    if (timeout.aborted || (error instanceof Error && error.name === "TimeoutError")) throw readerError(`${request.label}超时，请重试。`, 504);
    if (error instanceof DirectError) throw readerError(error.message, error.status === 408 || error.status === 504 ? 504 : 502);
    if (error instanceof InvalidExplanationStream || error instanceof SyntaxError) throw readerError(`未能生成完整${request.resultLabel}，请稍后再试。`, 502);
    throw readerError("无法连接 302.AI，请稍后重试。", 502);
  }
}

function streamExplanation<T>(requestSignal: AbortSignal, run: (signal: AbortSignal, onDelta: (delta: string) => void) => Promise<T>): Response {
  const canceled = new AbortController();
  const signal = AbortSignal.any([requestSignal, canceled.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (frame: ExplanationFrame<T>) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(frame) + "\n"));
      };
      try {
        const result = await run(signal, delta => send({ type: "delta", delta }));
        send({ type: "result", result });
      } catch (error) {
        if (!signal.aborted) {
          let message = "请求失败，请稍后再试。";
          let status = 502;
          if (error instanceof Response) {
            status = error.status;
            const body = await error.json<{ error?: string }>().catch(() => null);
            if (typeof body?.error === "string" && body.error) message = body.error;
          }
          if (status >= 500) captureException(new Error(`Explanation operation returned ${status}`));
          send({ type: "error", error: message, status });
        }
      } finally {
        if (!canceled.signal.aborted) controller.close();
      }
    },
    cancel() {
      canceled.abort();
    },
  });
  return new Response(stream, { headers: { "Content-Type": `${EXPLANATION_STREAM_TYPE}; charset=utf-8`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

async function loadHighlightList(db: D1Database | undefined, env: NotionSource, page: number) {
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

function coverIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/book\/p\/([^/]+)$/);
  return match?.[1] && NOTION_PAGE_ID.test(match[1]) ? match[1] : null;
}

function highlightRanges(data: URLSearchParams): Array<{ start: number; end: number; quote: string }> {
  try {
    return selectionRanges(data);
  } catch {
    throw readerError("选区无效。", 400);
  }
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
  if (selected.results.length < ranges.length) throw readerError("每篇文章最多保存 200 条划线。", 429);
  return selected.results;
}

const worker = {
  async fetch(request: Request, env: WorkerBindings, ctx?: OpenApiCacheContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/wordbook") return readWordbook(request, env);
    if (url.pathname === OPEN_API_FAVORITES_PATH || url.pathname === OPEN_API_HIGHLIGHTS_PATH || url.pathname === publicWordbookPath) {
      const parsed = parseOpenApiRequest(request);
      if (!parsed.ok) return parsed.response;
      const scope = url.pathname === OPEN_API_FAVORITES_PATH ? "favorites" : url.pathname === publicWordbookPath ? "wordbook" : "highlights";
      const secret = env.FAVORITE_SESSION_SECRET;
      const publicOrigin = resolvePublicOrigin(env.PUBLIC_ORIGIN);
      if (!secret || secret.length < 32 || !publicOrigin) return openApiError(request, "Public API is not configured.", 503);
      if (scope === "wordbook") {
        if (!env.HIGHLIGHTS_DB) return openApiError(request, "Wordbook API is not configured.", 503);
        try {
          const decoded = parsed.cursor ? await decodeOpenApiCursor(secret, "wordbook", parsed.cursor) : null;
          if (parsed.cursor && !decoded) return openApiError(request, "Invalid cursor.", 400);
          if (parsed.canonicalLocation) return openApiCanonicalRedirect(parsed.canonicalLocation);
          return await openApiJsonResponse(request, "wordbook", await wordbookPage(env.HIGHLIGHTS_DB, publicOrigin, secret, parsed.limit, decoded));
        } catch (error) {
          captureException(error);
          return openApiError(request, "Temporarily unavailable, please try again later.", 502);
        }
      }
      if (!env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) {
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
      if (id === null) return readerError("未找到文章。", 404);
      if (!env.HIGHLIGHTS_DB) return readerError("划线数据库未配置。", 503);
      const db = env.HIGHLIGHTS_DB;
      return favoriteRequest(
        request,
        env,
        code,
        async (desired, data) => {
          const action = data.get("action") || "";
          if (action === "verify") return { verified: true };
          if (action === "delete-word") {
            const wordId = data.get("id") || "";
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(wordId)) throw readerError("词条无效。", 400);
            const result = await db.prepare("DELETE FROM wordbook WHERE id=? AND excerpt_number=?").bind(wordId, id).run();
            if (result.meta.changes) purgeOpenApiCache(ctx, [OPEN_API_WORDBOOK_TAG]);
            return { deleted: !!result.meta.changes };
          }
          if (action === "delete") {
            const highlightId = data.get("id") || "";
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(highlightId)) throw readerError("划线无效。", 400);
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
          const usesAi = isReaderAiAction(action);
          if (action && action !== "highlight" && action !== "relocate" && action !== "save-word" && !usesAi) throw readerError("操作无效。", 400);
          const relocating = action === "relocate";
          const save = action === "explain" && data.get("save") === "1";
          const relocateId = relocating ? data.get("id") || "" : "";
          if (relocating && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(relocateId)) throw readerError("划线无效。", 400);
          const field = data.get("field") || "";
          if (!/^(original|translation|terms)$/.test(field)) throw readerError("选区无效。", 400);
          const ranges = highlightRanges(data);
          if (relocating && ranges.length !== 1) throw readerError("重新定位仅支持单个连续选区。", 400);
          const provider = usesAi ? data.get("provider") : null;
          if ((provider !== null && !isReaderAiProvider(provider)) || (usesAi && data.getAll("provider").length > 1)) throw readerError("AI 服务无效。", 400);
          const wantsDirect = data.get("direct") === "1" && data.getAll("direct").length === 1;
          if (provider === "openai") {
            if (!wantsDirect) throw readerError("OpenAI 需要直连，请刷新页面后重试。", 409);
            if (!request.headers.get("Accept")?.includes("application/json") || !(await isReadAuthorized(request, env))) throw readerError("请先登录。", 401);
          }
          const quote = usesAi || action === "save-word" ? ranges.map(range => range.quote).join("\n") : "";
          let detail: ReturnType<typeof studyDetailTarget>;
          if (action === "study") {
            try {
              detail = studyDetailTarget(quote, data);
            } catch (error) {
              if (error instanceof DirectError) throw readerError(error.message, error.status);
              throw error;
            }
          }
          const aiRoute = usesAi ? readerAiRoute(env, provider, wantsDirect) : undefined;
          if (aiRoute?.kind === "direct") {
            checkAbort(request.signal);
            if (!save) return { direct: aiRoute.config };
          }
          if (provider === "openai" && !aiRoute) throw readerError("OpenAI 直连配置不可用，请联系管理员。", 503);
          if (!env.NOTION_TOKEN || !env.NOTION_EXCERPTS_DATA_SOURCE_ID) throw readerError("文章服务未配置。", 503);
          const excerpt = await fetchExcerptByShortId({ NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: env.NOTION_EXCERPTS_DATA_SOURCE_ID }, id);
          if (!excerpt) throw readerError("未找到文章。", 404);
          const text = bodyText(excerpt, field);
          if (text === null) throw readerError("划线内容不存在。", 400);
          if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw readerError("正文已更新，请刷新后重试。", 409);
          if (action === "save-word") return saveWord(db, id, field, data, quote, ctx);
          if (relocating) {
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
          if (usesAi) {
            if (!aiRoute) throw readerError(action === "study" ? "学习暂不可用。" : "解释暂不可用。", 503);
            checkAbort(request.signal);
            const highlights = save ? await saveHighlights(db, id, excerpt.id, field, text, ranges, () => purgeOpenApiCache(ctx, [OPEN_API_HIGHLIGHTS_TAG])) : undefined;
            const saved = highlights ? { highlights } : {};
            if (aiRoute.kind === "direct") {
              checkAbort(request.signal);
              return { direct: aiRoute.config, ...saved };
            }
            const contextMode = data.get("context") === "paragraph" ? "paragraph" : data.get("context") === "around" ? "around" : "";
            const context = !detail && contextMode ? explainContext(excerpt, field, ranges, contextMode) : "";
            const aiRequest = readerAiRequest(action, excerpt.title, context, quote, detail);
            if (!detail && data.get("stream") === "1" && request.headers.get("Accept")?.includes("application/json")) {
              return streamExplanation(request.signal, async (signal, onDelta) => ({ ok: true, favorite: desired, ...(await proxyAi(aiRoute.config, aiRequest, signal, onDelta)), ...saved }));
            }
            return { ...(await proxyAi(aiRoute.config, aiRequest, request.signal)), ...saved };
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
          const source = notionSource(env, "excerpts");
          if (!source) throw new Error("Notion is not configured");
          const excerpt = await fetchExcerptByShortId(source, shortId);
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
          const source = notionSource(env, "excerpts");
          if (!source) throw new Error("Notion is not configured");
          const excerpt = await fetchExcerptByShortId(source, shortId);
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
    const shortId = detailShortId ?? (readerApi ? pathCodeId(url.pathname, "/s") : null);
    const imageMatch = url.pathname.match(/^\/read\/p\/([^/]+)\/([^/]+)$/);
    const imageIds = imageMatch && NOTION_PAGE_ID.test(imageMatch[1] ?? "") && NOTION_PAGE_ID.test(imageMatch[2] ?? "") ? [imageMatch[1]!, imageMatch[2]!] : null;
    const usesExcerpts = isExcerptFeed || isEinkList || isEinkSearch || shortId !== null || Boolean(imageIds);
    if (!isBookFeed && !usesExcerpts && !coverId) {
      if (!readerApi && /^\/[rs](?:\/|$)/.test(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
        const page = einkDocument("未找到文章", '<h1>未找到文章</h1><p>请检查链接是否完整。</p><a class="btn" href="/reader">返回列表</a>');
        return new Response(request.method === "HEAD" ? null : page, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
      }
      return readerApi ? readerError("未找到文章。", 404) : new Response("Not found", { status: 404 });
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
      return readerApi ? readerError("阅读服务未配置。", 503) : new Response("Feed is not configured", { status: 503 });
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
        if (!excerpt) return readerApi ? readerError("未找到文章。", 404) : new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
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
        if (rawCursor && !SEARCH_CURSOR.test(rawCursor)) return readerError("搜索参数无效。", 400);
        if (!query) return readerResponse({ query: "", items: [], hasMore: false, nextCursor: null }, request.method, false);
        const result = await searchExcerptPages(configured, query, rawCursor || undefined);
        return readerResponse({ query, ...result, items: result.items.map(readerItem) }, request.method, false);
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
            (await fetchBookPages(configured)).map(bookFromPage).filter((item): item is Book => item !== null),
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
      if (readerApi) return readerError(isEinkSearch ? "搜索失败，请稍后重试。" : "暂时无法读取，请稍后重试。", 502);
      return new Response(coverId || imageIds ? "Image temporarily unavailable" : isEinkList || shortId !== null ? "Page temporarily unavailable" : "Feed temporarily unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  },
};

export default worker;
