import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import test from "node:test";
import worker from "../src/index.ts";
import type { NotionPage } from "../src/server/content.ts";
import { shareCode } from "../src/server/share-code.ts";
import type { PublicCursorPage } from "../src/reader/data.ts";
import { decodeOpenApiCursor, DEFAULT_PUBLIC_ORIGIN, encodeOpenApiCursor, etagMatches, OPEN_API_FAVORITES_TAG, OPEN_API_HIGHLIGHTS_TAG, type OpenApiCacheContext, type PublicFavoriteItem, type PublicHighlightItem } from "../src/server/open-api.ts";

const origin = "https://example.workers.dev";
const secret = "0123456789abcdef0123456789abcdef";

const OPEN_API_FAVORITES_PATH = "/api/public/favorites";
const OPEN_API_HIGHLIGHTS_PATH = "/api/public/highlights";

function excerptPage(idNum: number, overrides: Partial<NotionPage> = {}): NotionPage {
  const pageId = `408e75a1-639c-8152-ab6f-${String(idNum).padStart(12, "0")}`;
  return {
    id: pageId,
    url: `https://www.notion.so/${pageId}`,
    created_time: `2026-10-${String((idNum % 28) + 1).padStart(2, "0")}T08:00:00.000Z`,
    last_edited_time: `2026-11-${String((idNum % 28) + 1).padStart(2, "0")}T12:00:00.000Z`,
    properties: {
      ID: { type: "unique_id", unique_id: { number: idNum } },
      标题: { type: "rich_text", rich_text: [{ plain_text: `Original Title ${idNum}` }] },
      标题翻译: { type: "rich_text", rich_text: [{ plain_text: `译文标题${idNum}` }] },
      原文语言: { type: "select", select: { name: "英文" } },
      正文翻译: { type: "rich_text", rich_text: [{ plain_text: `这是第${idNum}篇的译文正文，不应出现在开放列表里。` }] },
      正文: { type: "rich_text", rich_text: [{ plain_text: `Private original body ${idNum}` }] },
      专有名词与术语: { type: "rich_text", rich_text: [{ plain_text: `Private glossary ${idNum}` }] },
      出处: { type: "rich_text", rich_text: [{ plain_text: `The Example Journal ${idNum}` }] },
      作者: { type: "rich_text", rich_text: [{ plain_text: `Alice ${idNum}` }] },
      出版方: { type: "rich_text", rich_text: [{ plain_text: `Press ${idNum}` }] },
      章节: { type: "rich_text", rich_text: [{ plain_text: `Ch.${idNum}` }] },
      原文链接: { type: "url", url: `https://source.example/articles/${idNum}` },
      发布日期: { type: "date", date: { start: `2026-09-${String((idNum % 28) + 1).padStart(2, "0")}` } },
      已收藏: { type: "checkbox", checkbox: true },
    },
    ...overrides,
  };
}

function highlightsDatabase() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("migrations/0001_highlights.sql", "utf8"));
  sql.exec(readFileSync("migrations/0002_highlight_terms.sql", "utf8"));
  sql.exec(readFileSync("migrations/0003_highlight_length.sql", "utf8"));
  const db = {
    async batch(statements: { all: () => Promise<unknown> }[]) {
      const results = [];
      sql.exec("BEGIN");
      try {
        for (const statement of statements) results.push(await statement.all());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
    prepare(query: string) {
      return {
        bind(...args: SQLInputValue[]) {
          return {
            async run() {
              const outcome = sql.prepare(query).run(...args);
              return { meta: { changes: Number(outcome.changes) } };
            },
            async first() {
              return sql.prepare(query).get(...args) ?? null;
            },
            async all() {
              return { results: sql.prepare(query).all(...args) };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { db, sql };
}

function cacheSpy() {
  const purgedTags: string[][] = [];
  const tasks: Promise<unknown>[] = [];
  const ctx: OpenApiCacheContext = {
    waitUntil(promise) {
      tasks.push(promise);
    },
    cache: {
      async purge(options) {
        purgedTags.push(options.tags ?? []);
        return { success: true, errors: [] };
      },
    },
  };
  return {
    ctx,
    purgedTags,
    async flush() {
      await Promise.all(tasks);
    },
  };
}

test("open API cursors are deterministic, opaque, tamper-proof, scope-bound, and round-trip max Notion cursors", async () => {
  const notionCursor = "408e75a1-639c-8152-ab6f-000000000042";
  const fav1 = await encodeOpenApiCursor(secret, "favorites", { c: notionCursor });
  const fav2 = await encodeOpenApiCursor(secret, "favorites", { c: notionCursor });
  assert.equal(fav1, fav2, "identical payloads produce identical cacheable cursors");
  assert.doesNotMatch(fav1, /408e75a1|000000000042/);
  assert.ok(!Buffer.from(fav1, "base64url").toString("utf8").includes(notionCursor));

  assert.deepEqual(await decodeOpenApiCursor(secret, "favorites", fav1), { c: notionCursor });
  assert.equal(await decodeOpenApiCursor(secret, "highlights", fav1), null, "favorites cursor rejected on highlights");
  assert.equal(await decodeOpenApiCursor("fedcba9876543210fedcba9876543210", "favorites", fav1), null, "wrong secret rejected");

  const tampered = fav1.slice(0, -1) + (fav1.endsWith("A") ? "B" : "A");
  assert.equal(await decodeOpenApiCursor(secret, "favorites", tampered), null);
  assert.equal(await decodeOpenApiCursor(secret, "favorites", "not-a-valid-cursor"), null);

  // Changing unused trailing bits in base64url must also be rejected for canonical cache keys.
  const b64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  if (fav1.length % 4 !== 0) {
    const lastIdx = b64Alphabet.indexOf(fav1.at(-1)!);
    const nonCanonical = fav1.slice(0, -1) + b64Alphabet[lastIdx ^ 1]!;
    assert.equal(await decodeOpenApiCursor(secret, "favorites", nonCanonical), null);
  }

  // Even a worst-case 1024-char Notion cursor full of JSON-escaped characters round-trips cleanly.
  const worstCaseNotionCursor = '"\\'.repeat(512);
  const encodedLong = await encodeOpenApiCursor(secret, "favorites", { c: worstCaseNotionCursor });
  assert.deepEqual(await decodeOpenApiCursor(secret, "favorites", encodedLong), { c: worstCaseNotionCursor });

  const hl = await encodeOpenApiCursor(secret, "highlights", { t: "2026-12-01T10:00:00.000Z", i: "11111111-1111-4111-8111-111111111111" });
  assert.deepEqual(await decodeOpenApiCursor(secret, "highlights", hl), { t: "2026-12-01T10:00:00.000Z", i: "11111111-1111-4111-8111-111111111111" });
  assert.equal(await decodeOpenApiCursor(secret, "favorites", hl), null, "highlights cursor rejected on favorites");
});

test("etagMatches follows RFC 9110 §8.8.3 weak comparison strictly", () => {
  assert.equal(etagMatches('W/"abc123"', 'W/"abc123"'), true);
  assert.equal(etagMatches('"abc123"', 'W/"abc123"'), true);
  assert.equal(etagMatches('"other", W/"abc123"', 'W/"abc123"'), true);
  assert.equal(etagMatches('"foo\\", W/"abc123"', 'W/"abc123"'), true, "backslash is a literal etagc, not an escape");
  assert.equal(etagMatches('"a,b", W/"abc123"', 'W/"abc123"'), true, "commas inside quotes are part of etagc");
  assert.equal(etagMatches("*", 'W/"abc123"'), true);
  assert.equal(etagMatches('w/"abc123"', 'W/"abc123"'), false, "weak prefix W/ is case-sensitive");
  assert.equal(etagMatches('not-an-etag"abc123"garbage', 'W/"abc123"'), false, "malformed tokens must not match");
  assert.equal(etagMatches('W/"abc123" trailing', 'W/"abc123"'), false);
  assert.equal(etagMatches('W/"different"', 'W/"abc123"'), false);
  assert.equal(etagMatches(null, 'W/"abc123"'), false);
});

test("public favorites API paginates via opaque cursors, protects private fields, and emits Cloudflare CDN cache headers", async t => {
  const originalFetch = globalThis.fetch;
  const viewFilter = { property: "已收藏", checkbox: { equals: true } };
  const pages = [excerptPage(1), { ...excerptPage(2), properties: { ...excerptPage(2).properties, 正文翻译: { type: "rich_text", rich_text: [] } } }, excerptPage(3), excerptPage(4)];
  const queries: Array<{ page_size?: number; start_cursor?: string; filter?: unknown; sorts?: unknown }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input);
    if (href.includes("/views/fav-view")) {
      return Response.json({ data_source_id: "excerpts-source", filter: viewFilter });
    }
    if (href.includes("/data_sources/excerpts-source/query")) {
      const body = JSON.parse(String(init?.body)) as { page_size: number; start_cursor?: string; filter?: unknown; sorts?: unknown };
      queries.push(body);
      if (body.start_cursor === "expired-cursor") {
        return Response.json({ object: "error", status: 400, code: "validation_error", message: "The start_cursor provided is invalid." }, { status: 400 });
      }
      if (body.start_cursor === "filter-error-cursor") {
        return Response.json({ object: "error", status: 400, code: "validation_error", message: "filter configuration is invalid" }, { status: 400 });
      }
      const start = Number(body.start_cursor ?? 0);
      const end = Math.min(start + body.page_size, pages.length);
      return Response.json({
        results: pages.slice(start, end),
        has_more: end < pages.length,
        next_cursor: end < pages.length ? String(end) : null,
      });
    }
    throw new Error(`Unexpected fetch: ${href}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = {
    NOTION_TOKEN: "secret-notion-token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_SESSION_SECRET: secret,
  };

  const first = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=2`, { headers: { "Cache-Control": "no-cache" } }), env);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(first.headers.get("Cache-Control"), "public, max-age=60");
  assert.equal(first.headers.get("Cloudflare-CDN-Cache-Control"), "public, max-age=300, stale-while-revalidate=3600, stale-if-error=86400");
  assert.equal(first.headers.get("Cache-Tag"), OPEN_API_FAVORITES_TAG);
  assert.equal(first.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(first.headers.get("Access-Control-Expose-Headers"), "ETag");
  assert.equal(first.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(first.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(first.headers.get("Content-Security-Policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(first.headers.get("Set-Cookie"), null);
  assert.equal(first.headers.get("Vary"), null);
  const etag = first.headers.get("ETag");
  assert.match(etag ?? "", /^W\/"[0-9a-f]{32}"$/);

  const firstText = await first.text();
  assert.ok(!firstText.includes("notion.so"), "never leaks Notion URLs");
  assert.ok(!firstText.includes("408e75a1-639c-8152"), "never leaks Notion page IDs");
  assert.ok(!firstText.includes("译文正文"), "never leaks article body");
  assert.ok(!firstText.includes("Private original body"), "never leaks original body");
  assert.ok(!firstText.includes("Private glossary"), "never leaks glossary");
  assert.ok(!firstText.includes("/r/"), "never links to private reader route");

  const page1 = JSON.parse(firstText) as PublicCursorPage<PublicFavoriteItem>;
  assert.equal(page1.items.length, 2);
  assert.equal(page1.items[0]?.code, shareCode(1));
  assert.equal(page1.items[0]?.title, "译文标题 1");
  assert.equal(page1.items[0]?.shareUrl, `${DEFAULT_PUBLIC_ORIGIN}/s/${shareCode(1)}`);
  assert.equal(page1.items[0]?.originalUrl, "https://source.example/articles/1");
  assert.equal(page1.items[0]?.publishedDate, "2026-09-02");
  assert.equal(page1.items[0]?.updatedAt, "2026-11-02T12:00:00.000Z");
  assert.equal(page1.items[1]?.code, shareCode(3), "invalid Notion page #2 is skipped cleanly");
  assert.equal(page1.hasMore, true);
  assert.ok(page1.nextCursor);
  assert.deepEqual(queries[0]?.filter, viewFilter);
  assert.deepEqual(queries[0]?.sorts, [{ timestamp: "last_edited_time", direction: "descending" }]);

  // Different request origin/scheme produces the exact same canonical shareUrl and ETag (hostless Workers Cache safe).
  const altHost = await worker.fetch(new Request(`http://alt-domain.example${OPEN_API_FAVORITES_PATH}?limit=2`), env);
  assert.equal(altHost.status, 200);
  assert.equal(altHost.headers.get("ETag"), etag);
  const altBody = await altHost.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.equal(altBody.items[0]?.shareUrl, `${DEFAULT_PUBLIC_ORIGIN}/s/${shareCode(1)}`);

  // Conditional ETag request from another origin returns 304 Not Modified with cache and CORS headers preserved.
  const notModified = await worker.fetch(new Request(`https://other.example${OPEN_API_FAVORITES_PATH}?limit=2`, { headers: { "If-None-Match": etag! } }), env);
  assert.equal(notModified.status, 304);
  assert.equal(await notModified.text(), "");
  assert.equal(notModified.headers.get("ETag"), etag);
  assert.equal(notModified.headers.get("Cache-Tag"), OPEN_API_FAVORITES_TAG);
  assert.equal(notModified.headers.get("Access-Control-Expose-Headers"), "ETag");
  assert.equal(notModified.headers.get("Cloudflare-CDN-Cache-Control"), "public, max-age=300, stale-while-revalidate=3600, stale-if-error=86400");

  // HEAD request returns headers with empty body.
  const head = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=2`, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(head.headers.get("ETag"), etag);

  // Non-canonical query order redirects (308) to canonical cursor-first URL without querying Notion.
  const queriesBeforeRedirect = queries.length;
  const reordered = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=2&cursor=${page1.nextCursor!}`), env);
  assert.equal(reordered.status, 308);
  assert.equal(reordered.headers.get("Location"), `${OPEN_API_FAVORITES_PATH}?cursor=${page1.nextCursor!}&limit=2`);
  assert.equal(queries.length, queriesBeforeRedirect);

  // Explicit default limit=20 redirects (308) to bare path without querying Notion.
  const defaultLimit = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=20`), env);
  assert.equal(defaultLimit.status, 308);
  assert.equal(defaultLimit.headers.get("Location"), OPEN_API_FAVORITES_PATH);
  assert.equal(queries.length, queriesBeforeRedirect);

  // Second page via canonical signed cursor.
  const second = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?cursor=${page1.nextCursor!}&limit=2`), env);
  assert.equal(second.status, 200);
  const page2 = await second.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0]?.code, shareCode(4));
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);

  // Validly signed but expired Notion start_cursor yields 400.
  const expiredCursor = await encodeOpenApiCursor(secret, "favorites", { c: "expired-cursor" });
  const expired = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?cursor=${expiredCursor}`), env);
  assert.equal(expired.status, 400);
  assert.equal(expired.headers.get("Cache-Control"), "no-store");

  // Unrelated Notion 400 validation error returns 502 (never misclassified as expired cursor).
  t.mock.method(console, "error", () => {});
  const filterErrCursor = await encodeOpenApiCursor(secret, "favorites", { c: "filter-error-cursor" });
  const filterErr = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?cursor=${filterErrCursor}`), env);
  assert.equal(filterErr.status, 502);
  assert.equal(filterErr.headers.get("Cache-Control"), "no-store");
});

test("public favorites always enforces the favorite checkbox constraint even if Notion view filters are removed", async t => {
  const originalFetch = globalThis.fetch;
  const observedFilters: unknown[] = [];
  let currentView: Record<string, unknown> = { data_source_id: "excerpts-source", filter: null, quick_filters: {} };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input);
    if (href.includes("/views/fav-view")) return Response.json(currentView);
    if (href.includes("/data_sources/excerpts-source/query")) {
      const body = JSON.parse(String(init?.body)) as { filter?: unknown };
      observedFilters.push(body.filter);
      return Response.json({ results: [], has_more: false, next_cursor: null });
    }
    throw new Error(`Unexpected fetch: ${href}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_SESSION_SECRET: secret,
  };

  const res1 = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}`), env);
  assert.equal(res1.status, 200);
  assert.deepEqual(observedFilters[0], { property: "已收藏", checkbox: { equals: true } });

  currentView = { data_source_id: "excerpts-source", filter: { property: "原文语言", select: { equals: "中文" } } };
  const res2 = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}`), env);
  assert.equal(res2.status, 200);
  assert.deepEqual(observedFilters[1], {
    and: [
      { property: "原文语言", select: { equals: "中文" } },
      { property: "已收藏", checkbox: { equals: true } },
    ],
  });
});

test("public favorites round-trips long upstream Notion cursors and rejects oversized upstream cursors as 502", async t => {
  const originalFetch = globalThis.fetch;
  const longCursor = "x".repeat(740);
  let upstreamCursor = longCursor;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input);
    if (href.includes("/views/fav-view")) return Response.json({ data_source_id: "source" });
    const body = JSON.parse(String(init?.body)) as { start_cursor?: string };
    if (body.start_cursor === longCursor) {
      return Response.json({ results: [excerptPage(2)], has_more: false, next_cursor: null });
    }
    return Response.json({ results: [excerptPage(1)], has_more: true, next_cursor: upstreamCursor });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_SESSION_SECRET: secret,
  };

  const first = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=1`), env);
  assert.equal(first.status, 200);
  const page1 = await first.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.ok(page1.nextCursor);
  const second = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?cursor=${page1.nextCursor}&limit=1`), env);
  assert.equal(second.status, 200);
  const page2 = await second.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.equal(page2.items[0]?.code, shareCode(2));

  t.mock.method(console, "error", () => {});
  upstreamCursor = "z".repeat(1025);
  const invalidUpstream = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}?limit=1`), env);
  assert.equal(invalidUpstream.status, 502);
});

test("public highlights API uses keyset cursor pagination with tie-breaking, safe fields, and edge caching", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());

  const insert = sql.prepare('INSERT INTO highlights (id,excerpt_number,excerpt_page_id,field,start,"end",quote,prefix,suffix,body_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insert.run("00000000-0000-4000-8000-000000000001", 10, "408e75a1-639c-8152-ab6f-000000000010", "translation", 0, 4, "最早划线", "pre1", "suf1", "hash1", "2026-12-01T10:00:00.000Z");
  insert.run("00000000-0000-4000-8000-000000000002", 11, "408e75a1-639c-8152-ab6f-000000000011", "original", 10, 18, "同秒较小ID", "pre2", "suf2", "hash2", "2026-12-02T10:00:00.000Z");
  insert.run("00000000-0000-4000-8000-000000000003", 10, "408e75a1-639c-8152-ab6f-000000000010", "terms", 20, 26, "同秒较大ID", "pre3", "suf3", "hash3", "2026-12-02T10:00:00.000Z");
  insert.run("00000000-0000-4000-8000-000000000004", 99, "408e75a1-639c-8152-ab6f-000000000099", "translation", 0, 5, "文章已删划线", "pre4", "suf4", "hash4", "2026-12-03T10:00:00.000Z");

  const originalFetch = globalThis.fetch;
  let notionCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input);
    if (href.includes("/data_sources/excerpts-source/query")) {
      notionCalls += 1;
      const body = JSON.parse(String(init?.body)) as { filter?: { or?: Array<{ unique_id?: { equals?: number } }> } };
      const wanted = new Set((body.filter?.or ?? []).map(item => item.unique_id?.equals));
      const results = [10, 11].filter(id => wanted.has(id)).map(id => excerptPage(id));
      return Response.json({ results, has_more: false, next_cursor: null });
    }
    throw new Error(`Unexpected fetch: ${href}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "secret-notion-token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    FAVORITE_SESSION_SECRET: secret,
    PUBLIC_ORIGIN: "https://reader.example.com",
  };

  // Page 1 (limit=2): gets #4 (12-03) and #3 (12-02, larger id).
  const res1 = await worker.fetch(new Request(`${origin}${OPEN_API_HIGHLIGHTS_PATH}?limit=2`), env);
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get("Cache-Control"), "public, max-age=60");
  assert.equal(res1.headers.get("Cloudflare-CDN-Cache-Control"), "public, max-age=600, stale-while-revalidate=3600, stale-if-error=86400");
  assert.equal(res1.headers.get("Cache-Tag"), OPEN_API_HIGHLIGHTS_TAG);
  assert.equal(res1.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res1.headers.get("Access-Control-Expose-Headers"), "ETag");
  const text1 = await res1.text();
  assert.ok(!text1.includes("notion.so"), "never leaks Notion URL");
  assert.ok(!text1.includes("hash4"), "never leaks body_hash");
  assert.ok(!text1.includes("pre4"), "never leaks prefix");
  assert.ok(!text1.includes("suf4"), "never leaks suffix");
  assert.ok(!text1.includes("408e75a1-639c-8152"), "never leaks excerpt_page_id");

  const page1 = JSON.parse(text1) as PublicCursorPage<PublicHighlightItem>;
  assert.equal(page1.items.length, 2);
  assert.equal(page1.items[0]?.id, "00000000-0000-4000-8000-000000000004");
  assert.equal(page1.items[0]?.article, null, "deleted article gracefully returns null");
  assert.equal(page1.items[0]?.shareUrl, `https://reader.example.com/s/${shareCode(99)}`);
  assert.equal(page1.items[1]?.id, "00000000-0000-4000-8000-000000000003");
  assert.equal(page1.items[1]?.field, "terms");
  assert.equal(page1.items[1]?.article?.title, "译文标题 10");
  assert.equal(page1.hasMore, true);
  assert.ok(page1.nextCursor);

  // Page 2 (limit=2): tie-breaks on same created_at and returns #2 then #1.
  const res2 = await worker.fetch(new Request(`${origin}${OPEN_API_HIGHLIGHTS_PATH}?cursor=${page1.nextCursor!}&limit=2`), env);
  assert.equal(res2.status, 200);
  const page2 = await res2.json<PublicCursorPage<PublicHighlightItem>>();
  assert.deepEqual(
    page2.items.map(item => item.id),
    ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000001"],
  );
  assert.equal(page2.items[0]?.article?.code, shareCode(11));
  assert.equal(page2.items[1]?.article?.code, shareCode(10));
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);

  // Empty table skips Notion fetch completely.
  sql.exec("DELETE FROM highlights");
  const callsBeforeEmpty = notionCalls;
  const emptyRes = await worker.fetch(new Request(`${origin}${OPEN_API_HIGHLIGHTS_PATH}`), env);
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(await emptyRes.json(), { items: [], hasMore: false, nextCursor: null });
  assert.equal(notionCalls, callsBeforeEmpty);
});

test("open APIs reject raw query cache-busting, cache-key headers, bad methods, forged cursors, and emit empty HEAD error bodies", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("should not reach upstream on invalid requests");
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_SESSION_SECRET: secret,
  };

  const forbiddenHeaders: Array<[string, string]> = [
    ["Authorization", "Bearer spoof"],
    ["X-HTTP-Method-Override", "GET"],
    ["X-HTTP-Method", "GET"],
    ["X-Method-Override", "GET"],
    ["X-Forwarded-Host", "evil.invalid"],
    ["X-Host", "evil.invalid"],
    ["X-Forwarded-Scheme", "http"],
    ["X-Original-URL", "/bust"],
    ["X-Rewrite-URL", "/bust"],
    ["Forwarded", "host=evil.invalid"],
    ["Cloudflare-Workers-Version-Key", "bust"],
  ];

  const badQueries = [
    "?",
    "?&",
    "?&&",
    "?_=12345",
    "?foo=bar",
    "?%6cimit=20",
    "?limit=%32%30",
    "?&&limit=10&&",
    "?limit=10&",
    "?limit=10&limit=20",
    "?limit=0",
    "?limit=01",
    "?limit=51",
    "?limit=abc",
    "?limit=",
    "?cursor=",
    "?%63ursor=forged_invalid_cursor_123456789012345678901234567890",
    "?cursor=%41forged_invalid_cursor_12345678901234567890123456789",
    "?cursor=forged_invalid_cursor_123456789012345678901234567890",
    "?limit=20&cursor=forged_invalid_cursor_123456789012345678901234567890",
  ];

  for (const path of [OPEN_API_FAVORITES_PATH, OPEN_API_HIGHLIGHTS_PATH]) {
    const options = await worker.fetch(new Request(`${origin}${path}`, { method: "OPTIONS" }), env);
    assert.equal(options.status, 204);
    assert.equal(options.headers.get("Access-Control-Allow-Origin"), "*");
    assert.equal(options.headers.get("Access-Control-Allow-Methods"), "GET, HEAD, OPTIONS");
    assert.equal(options.headers.get("Access-Control-Allow-Headers"), "If-None-Match");
    assert.equal(options.headers.get("Cache-Control"), "public, max-age=86400");

    const post = await worker.fetch(new Request(`${origin}${path}`, { method: "POST" }), env);
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("Allow"), "GET, HEAD, OPTIONS");

    for (const [headerName, headerValue] of forbiddenHeaders) {
      const rejected = await worker.fetch(new Request(`${origin}${path}`, { headers: { [headerName]: headerValue } }), env);
      assert.equal(rejected.status, 400, `${headerName} must be rejected`);
      assert.equal(rejected.headers.get("Cache-Control"), "no-store");
    }

    for (const badQuery of badQueries) {
      const bad = await worker.fetch(new Request(`${origin}${path}${badQuery}`), env);
      assert.equal(bad.status, 400, `${path}${badQuery} should return 400`);
      assert.equal(bad.headers.get("Cache-Control"), "no-store");
    }

    // HEAD error responses must have an empty body per RFC 9110 §9.3.2.
    const headBad = await worker.fetch(new Request(`${origin}${path}?foo=bar`, { method: "HEAD" }), env);
    assert.equal(headBad.status, 400);
    assert.equal(await headBad.text(), "");

    const headMissingConfig = await worker.fetch(new Request(`${origin}${path}`, { method: "HEAD" }), { ...env, FAVORITE_SESSION_SECRET: "short" });
    assert.equal(headMissingConfig.status, 503);
    assert.equal(await headMissingConfig.text(), "");

    // Invalid PUBLIC_ORIGIN fails closed with 503.
    const badOrigin = await worker.fetch(new Request(`${origin}${path}`), { ...env, PUBLIC_ORIGIN: "https://example.com/extra-path" });
    assert.equal(badOrigin.status, 503);
  }

  assert.equal((await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}`), { ...env, NOTION_EXCERPTS_FAVORITES_VIEW_ID: undefined })).status, 503);
  assert.equal((await worker.fetch(new Request(`${origin}${OPEN_API_HIGHLIGHTS_PATH}`), { ...env, HIGHLIGHTS_DB: undefined })).status, 503);
  assert.equal(fetchCalls, 0, "no invalid request ever reached Notion");
});

test("favorite and highlight writes actively purge Cloudflare cache tags, including when post-commit highlight read fails", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());

  const code = shareCode(42);
  const page = excerptPage(42, {
    properties: {
      ID: { type: "unique_id", unique_id: { number: 42 } },
      标题: { type: "rich_text", rich_text: [{ plain_text: "测试" }] },
      原文语言: { type: "select", select: { name: "中文" } },
      正文: { type: "rich_text", rich_text: [{ plain_text: "甲乙丙丁" }] },
    },
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input);
    if (href.includes("/data_sources/source/query")) return Response.json({ results: [page], has_more: false });
    if (href.includes(`/pages/${page.id}`) && init?.method === "PATCH") return Response.json({ id: page.id });
    throw new Error(`Unexpected fetch: ${href}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_PIN: "012345",
    FAVORITE_SESSION_SECRET: secret,
    FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) },
  };

  // Obtain CSRF cookie & token.
  const csrfRes = await worker.fetch(new Request(`${origin}/read/favorite/${code}`, { headers: { Accept: "application/json" } }), env);
  const { csrf } = await csrfRes.json<{ csrf: string }>();
  const csrfCookie = csrfRes.headers.get("set-cookie")!.split(";")[0]!;

  // Unauthorized POST does NOT purge cache.
  const spy = cacheSpy();
  const unauthorized = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: csrfCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "1", pin: "999999" }),
    }),
    env,
    spy.ctx,
  );
  assert.equal(unauthorized.status, 401);
  await spy.flush();
  assert.deepEqual(spy.purgedTags, []);

  // Authorized favorite toggle purges open-api:favorites.
  const favRes = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: csrfCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "1", pin: "012345" }),
    }),
    env,
    spy.ctx,
  );
  assert.equal(favRes.status, 200);
  const sessionCookie = favRes.headers.get("set-cookie")!.split(";")[0]!;
  await spy.flush();
  assert.deepEqual(spy.purgedTags, [[OPEN_API_FAVORITES_TAG]]);

  // Authorized highlight create purges open-api:highlights.
  const createHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, field: "original", start: "0", end: "2", quote: "甲乙" }),
    }),
    env,
    spy.ctx,
  );
  assert.equal(createHl.status, 200);
  const created = await createHl.json<{ highlight: { id: string } }>();
  await spy.flush();
  assert.deepEqual(spy.purgedTags, [[OPEN_API_FAVORITES_TAG], [OPEN_API_HIGHLIGHTS_TAG]]);

  // Authorized highlight relocate purges open-api:highlights.
  const relocateHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, action: "relocate", id: created.highlight.id, field: "original", start: "2", end: "4", quote: "丙丁" }),
    }),
    env,
    spy.ctx,
  );
  assert.equal(relocateHl.status, 200);
  await spy.flush();
  assert.deepEqual(spy.purgedTags, [[OPEN_API_FAVORITES_TAG], [OPEN_API_HIGHLIGHTS_TAG], [OPEN_API_HIGHLIGHTS_TAG]]);

  // Authorized highlight delete purges open-api:highlights.
  const deleteHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, action: "delete", id: created.highlight.id }),
    }),
    env,
    spy.ctx,
  );
  assert.equal(deleteHl.status, 200);
  await spy.flush();
  assert.deepEqual(spy.purgedTags, [[OPEN_API_FAVORITES_TAG], [OPEN_API_HIGHLIGHTS_TAG], [OPEN_API_HIGHLIGHTS_TAG], [OPEN_API_HIGHLIGHTS_TAG]]);

  // If the post-insert SELECT fails after INSERT commits, open-api:highlights is still purged.
  const postCommitSpy = cacheSpy();
  const flakyDb = {
    prepare(query: string) {
      return {
        bind(...args: SQLInputValue[]) {
          return {
            async run() {
              const outcome = sql.prepare(query).run(...args);
              return { meta: { changes: Number(outcome.changes) } };
            },
            async all() {
              if (query.includes("SELECT id,field,start")) throw new Error("read after committed insert failed");
              return { results: sql.prepare(query).all(...args) };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  const failedRead = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, field: "original", start: "0", end: "2", quote: "甲乙" }),
    }),
    { ...env, HIGHLIGHTS_DB: flakyDb },
    postCommitSpy.ctx,
  );
  assert.equal(failedRead.status, 502);
  await postCommitSpy.flush();
  assert.deepEqual(postCommitSpy.purgedTags, [[OPEN_API_HIGHLIGHTS_TAG]]);

  // Cache purge failures never break write operations.
  const consoleMock = t.mock.method(console, "error", () => {});
  const failingTasks: Promise<unknown>[] = [];
  const failingCtx: OpenApiCacheContext = {
    waitUntil(promise) {
      failingTasks.push(promise);
    },
    cache: {
      async purge() {
        throw new Error("cache purge failed");
      },
    },
  };
  const unfavorite = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "0" }),
    }),
    env,
    failingCtx,
  );
  assert.equal(unfavorite.status, 200);
  await Promise.all(failingTasks);
  assert.equal(consoleMock.mock.callCount(), 1);
});

test("open APIs return uncached 502 when upstream fails and omit body on HEAD", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("upstream down", { status: 503 })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  t.mock.method(console, "error", () => {});
  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    FAVORITE_SESSION_SECRET: secret,
  };
  const response = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}`), env);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");

  const headFail = await worker.fetch(new Request(`${origin}${OPEN_API_FAVORITES_PATH}`, { method: "HEAD" }), env);
  assert.equal(headFail.status, 502);
  assert.equal(await headFail.text(), "");
});

test("public wordbook appends bounded contexts, preserves case and supports anonymous paging, search and removal", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());
  sql.exec(readFileSync("migrations/0005_wordbook.sql", "utf8"));
  sql.exec(readFileSync("migrations/0006_wordbook_contexts.sql", "utf8"));
  const code = shareCode(42);
  const quote = "First sentence. Rain fell. It stopped. The rain returned.";
  const page = excerptPage(42);
  page.properties!["正文"] = { type: "rich_text", rich_text: [{ plain_text: quote + "\n\nHidden text." }] };
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    assert.match(String(input), /data_sources\/source\/query/);
    return Response.json({ results: [page] });
  });
  const env = { HIGHLIGHTS_DB: db, NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: secret, FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) }, PUBLIC_ORIGIN: "https://public.example" };
  const spy = cacheSpy();
  const path = origin + "/read/highlight/" + code;
  const get = await worker.fetch(new Request(path, { headers: { Accept: "application/json" } }), env);
  const { csrf } = await get.json<{ csrf: string }>();
  const cookie = get.headers.get("set-cookie")!.split(";")[0]!;
  const ranges = (...words: string[]) =>
    JSON.stringify(
      words.map(word => {
        const start = quote.replace(/\s/g, "").indexOf(word);
        return { start, end: start + word.length, quote: word };
      }),
    );
  const save = { csrf, action: "save-word", field: "original", ranges: ranges("Rain") };
  const post = (changes: Record<string, string> = {}, session = "", site = origin) => worker.fetch(new Request(path, { method: "POST", headers: { Origin: site, Cookie: cookie + "; " + session, Accept: "application/json" }, body: new URLSearchParams({ ...save, ...changes }) }), env, spy.ctx);
  assert.equal((await post()).status, 401);
  assert.equal((await post({ pin: "012345", csrf: "bad" })).status, 403);
  assert.equal((await post({ pin: "012345" }, "", "https://other.test")).status, 403);
  const ok = await post({ pin: "012345", before: "forged", title: "forged", shareUrl: "https://forged.example/", gloss: "forged" });
  assert.equal(ok.status, 200);
  const session = ok.headers.get("set-cookie")!.split(";")[0]!;
  const saved = await ok.json<{ wordIds: string[] }>();
  assert.equal((await (await post({}, session)).json<{ added: number }>()).added, 0);
  assert.equal((await post({ action: "study", direct: "1", provider: "openai" }, session)).status, 400);
  assert.equal((await post({ word: "First" }, session)).status, 409);
  assert.equal((await post({ field: "title" }, session)).status, 400);
  assert.equal((await post({ ranges: "[]" }, session)).status, 400);
  const invalid = JSON.stringify([
    { start: 0, end: 5, quote: "First" },
    { start: 13, end: 14, quote: "." },
  ]);
  assert.equal((await post({ ranges: invalid }, session)).status, 400);
  assert.equal((await post({ ranges: save.ranges.replace("Rain", "Snow") }, session)).status, 409);
  await spy.flush();
  assert.deepEqual(spy.purgedTags, [["open-api:wordbook"]]);
  assert.equal(sql.prepare("SELECT id FROM highlights").get(), undefined);
  const base = origin + "/api/public/wordbook";
  const read = (suffix = "", init?: RequestInit) => worker.fetch(new Request(base + suffix, init), { HIGHLIGHTS_DB: db, FAVORITE_SESSION_SECRET: secret, PUBLIC_ORIGIN: env.PUBLIC_ORIGIN });
  const list = await read();
  assert.equal(list.status, 200);
  assert.equal(list.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(list.headers.get("Cache-Tag"), "open-api:wordbook");
  const result = await list.json<PublicCursorPage<import("../src/reader/wordbook.ts").SavedWord>>();
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.deepEqual(saved, { ok: true, favorite: true, saved: true, added: 1, wordIds: [item.id] });
  assert.equal(item.head, "Rain");
  assert.equal(item.lang, "en");
  assert.equal(item.text, "Rain fell.");
  assert.equal(item.gloss, "");
  assert.equal(item.shareUrl, "https://public.example/s/" + code);
  assert.equal(item.contexts.length, 1);
  const context = item.contexts[0];
  assert.deepEqual(context, {
    id: item.id,
    word: "Rain",
    text: item.text,
    offset: 0,
    position: 14,
    field: "original",
    title: "Original Title 42",
    source: "The Example Journal 42",
    author: "Alice 42",
    chapter: "Ch.42",
    before: "First sentence.",
    after: "It stopped.",
    code,
    shareUrl: item.shareUrl,
    createdAt: item.createdAt,
  });
  assert.doesNotMatch(JSON.stringify(result), /Hidden text|returned|notion\.so|source\.example|Private glossary|译文正文|forged/);
  assert.equal((await read("", { headers: { "If-None-Match": list.headers.get("ETag")! } })).status, 304);
  assert.equal((await read("", { method: "HEAD" })).body, null);
  assert.equal((await read("", { method: "OPTIONS" })).status, 204);
  assert.equal((await read("", { method: "POST" })).status, 405);
  assert.equal((await read("?limit=20")).status, 308);
  assert.equal((await read("?q=rain")).status, 400);
  const both = { ranges: ranges("Rain", "rain") };
  assert.deepEqual(await (await post(both, session)).json(), { ...saved, added: 1 });
  assert.deepEqual(await (await post(both, session)).json(), { ...saved, added: 0 });
  const updated = await (await read()).json<typeof result>();
  assert.equal(updated.items.length, 1);
  assert.equal(updated.items[0].id, item.id);
  assert.equal(updated.items[0].contexts.length, 2);
  const second = updated.items[0].contexts.find(c => c.word === "rain")!;
  assert.equal(second.offset, 4);
  assert.equal(second.text, "The rain returned.");
  assert.equal(second.after, "");
  // Older clients may still send the retired device preference.
  assert.equal((await post({ ranges: ranges("fell"), neighbors: "0" }, session)).status, 200);
  const calls = fetch.mock.callCount();
  sql.exec("UPDATE wordbook SET updated_at='2026-12-01T00:00:00.000Z'");
  const first = await (await read("?limit=1")).json<typeof result>();
  assert.ok(first.hasMore && first.nextCursor);
  const next = await (await read("?cursor=" + first.nextCursor + "&limit=1")).json<typeof result>();
  assert.ok(first.items[0].id > next.items[0].id);
  assert.equal(next.nextCursor, null);
  const cursor = await encodeOpenApiCursor(secret, "highlights", { t: item.createdAt, i: item.id });
  assert.equal((await read("?cursor=" + cursor)).status, 400);
  const lookup = (data: Record<string, string>) => worker.fetch(new Request(origin + "/api/wordbook", { method: "POST", headers: { Origin: origin }, body: new URLSearchParams(data) }), env);
  assert.equal((await lookup({ q: "x".repeat(201) })).status, 400);
  assert.equal((await lookup({ cursor })).status, 400);
  const search = await lookup({ q: "FeLL" });
  assert.equal(search.headers.get("Cache-Control"), "no-store");
  const matched = (await search.json<typeof result>()).items;
  assert.equal(matched.length, 2);
  const fell = matched.find(w => w.word === "fell")!;
  assert.equal(fell.contexts[0].before, "First sentence.");
  assert.equal(fell.contexts[0].after, "It stopped.");
  const extra = await (await lookup({ q: "RETURNED" })).json<typeof result>();
  assert.deepEqual(
    extra.items.map(w => w.id),
    [item.id],
  );
  for (const q of ["It stopped", "Example Journal", "Alice 42", "Ch.42"]) {
    assert.equal((await (await lookup({ q })).json<typeof result>()).items.length, 2);
  }
  const remove = { action: "delete-word", id: item.id };
  assert.equal((await post(remove)).status, 401);
  assert.equal((await post({ ...remove, id: "invalid" }, session)).status, 400);
  assert.equal((await (await post(remove, session)).json<{ deleted: boolean }>()).deleted, true);
  assert.equal((await (await post(remove, session)).json<{ deleted: boolean }>()).deleted, false);
  assert.deepEqual(
    (await (await read()).json<typeof result>()).items.map(w => w.head),
    ["fell"],
  );
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM wordbook_contexts").get()!.n, 1);
  assert.equal(fetch.mock.callCount(), calls);
  await spy.flush();
  assert.deepEqual(spy.purgedTags, Array(4).fill(["open-api:wordbook"]));
});

test("vocabulary migration keeps the old translation, source and timestamp without deriving neighboring text", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());
  sql.exec(readFileSync("migrations/0005_wordbook.sql", "utf8"));
  const insert = sql.prepare("INSERT INTO wordbook VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  insert.run("ambiguous", '["en","rain"]', 43, "original", "en", "rain", "rain", "", "", "", "雨", "rain and rain", "", "2026-11-01T00:00:00.000Z");
  insert.run("legacy", '["en","turn down"]', 42, "original", "en", "turn down", "turned down", "ipa", "", "短语动词", "拒绝", "She turned down the offer.", "她拒绝了提议。", "2026-12-01T00:00:00.000Z");
  sql.exec(readFileSync("migrations/0006_wordbook_contexts.sql", "utf8"));
  const response = await worker.fetch(new Request(origin + "/api/public/wordbook"), { HIGHLIGHTS_DB: db, FAVORITE_SESSION_SECRET: secret, PUBLIC_ORIGIN: "https://public.example" });
  const {
    items: [word, ambiguous],
  } = await response.json<PublicCursorPage<import("../src/reader/wordbook.ts").SavedWord>>();
  assert.equal(ambiguous.contexts[0].offset, null);
  assert.equal(ambiguous.contexts[0].position, null);
  assert.equal(word.head, "turn down");
  assert.equal(word.gloss, "拒绝");
  assert.equal(word.createdAt, word.updatedAt);
  assert.equal(word.meaning, "她拒绝了提议。");
  assert.equal(word.contexts.length, 1);
  const context = word.contexts[0];
  assert.equal(context.text, word.text);
  assert.equal(context.offset, 4);
  assert.equal(context.position, null);
  assert.equal(context.before + context.after, "");
  assert.equal(context.shareUrl, word.shareUrl);
});
