import { loginCookie } from "./session-fixture.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import test from "node:test";
import worker from "../src/index.ts";
import type { NotionPage } from "../src/server/content.ts";
import { shareCode } from "../src/server/share-code.ts";
import type { PublicCursorPage } from "../src/reader/data.ts";
import { decodeOpenApiCursor, encodeOpenApiCursor, etagMatches, type PublicFavoriteItem, type PublicHighlightItem } from "../src/server/open-api.ts";

const origin = "https://example.workers.dev";
const secret = "0123456789abcdef0123456789abcdef";

const linkEnv = {
  FAVORITE_SESSION_SECRET: secret,
  FAVORITE_PIN: "012345",
  FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) },
  COLLECTION_LINK_SECRET: "ab".repeat(32),
  PUBLIC_ORIGIN: origin,
};

async function issueLinks(env = linkEnv, site = env.PUBLIC_ORIGIN) {
  const cookie = await loginCookie(site, env);
  const response = await worker.fetch(new Request(site + "/api/collection-links", { method: "POST", headers: { Origin: site, Cookie: cookie } }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.match(response.headers.get("Cache-Control") || "", /no-store/);
  const { links } = await response.json<{ links: { favorites: string; highlights: string; wordbook: string } }>();
  return links;
}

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

test("public favorites API paginates via opaque cursors, protects private fields, and forbids shared caching", async t => {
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

  const { favorites } = await issueLinks();
  const env = {
    NOTION_TOKEN: "secret-notion-token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    ...linkEnv,
  };

  const first = await worker.fetch(new Request(`${favorites}&limit=2`, { headers: { "Cache-Control": "no-cache" } }), env);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(first.headers.get("Cache-Control"), "private, no-store");
  assert.equal(first.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
  assert.equal(first.headers.get("Cache-Tag"), null);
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
  assert.equal(page1.items[0]?.shareUrl, `${origin}/s/${shareCode(1)}`);
  assert.equal(page1.items[0]?.originalUrl, "https://source.example/articles/1");
  assert.equal(page1.items[0]?.publishedDate, "2026-09-02");
  assert.equal(page1.items[0]?.updatedAt, "2026-11-02T12:00:00.000Z");
  assert.equal(page1.items[1]?.code, shareCode(3), "invalid Notion page #2 is skipped cleanly");
  assert.equal(page1.hasMore, true);
  assert.ok(page1.nextCursor);
  assert.deepEqual(queries[0]?.filter, viewFilter);
  assert.deepEqual(queries[0]?.sorts, [{ timestamp: "last_edited_time", direction: "descending" }]);

  const altHost = await worker.fetch(new Request(favorites.replace(origin, "https://other.example")), env);
  assert.equal(altHost.status, 403);
  assert.equal(altHost.headers.get("Location"), null);

  const notModified = await worker.fetch(new Request(`${favorites}&limit=2`, { headers: { "If-None-Match": etag! } }), env);
  assert.equal(notModified.status, 304);
  assert.equal(await notModified.text(), "");
  assert.equal(notModified.headers.get("ETag"), etag);
  assert.equal(notModified.headers.get("Cache-Tag"), null);
  assert.equal(notModified.headers.get("Access-Control-Expose-Headers"), "ETag");
  assert.equal(notModified.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");

  // HEAD request returns headers with empty body.
  const head = await worker.fetch(new Request(`${favorites}&limit=2`, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(head.headers.get("ETag"), etag);

  const reordered = await worker.fetch(new Request(`${favorites}&limit=2&cursor=${page1.nextCursor!}`), env);
  assert.equal(reordered.status, 200);
  assert.equal(reordered.headers.get("Location"), null);
  const defaultLimit = await worker.fetch(new Request(`${favorites}&limit=20`), env);
  assert.equal(defaultLimit.status, 200);
  assert.equal(defaultLimit.headers.get("Location"), null);

  const second = await worker.fetch(new Request(`${favorites}&cursor=${page1.nextCursor!}&limit=2`), env);
  assert.equal(second.status, 200);
  const page2 = await second.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0]?.code, shareCode(4));
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);

  // Validly signed but expired Notion start_cursor yields 400.
  const expiredCursor = await encodeOpenApiCursor(secret, "favorites", { c: "expired-cursor" });
  const expired = await worker.fetch(new Request(`${favorites}&cursor=${expiredCursor}`), env);
  assert.equal(expired.status, 400);
  assert.equal(expired.headers.get("Cache-Control"), "private, no-store");

  // Unrelated Notion 400 validation error returns 502 (never misclassified as expired cursor).
  t.mock.method(console, "error", () => {});
  const filterErrCursor = await encodeOpenApiCursor(secret, "favorites", { c: "filter-error-cursor" });
  const filterErr = await worker.fetch(new Request(`${favorites}&cursor=${filterErrCursor}`), env);
  assert.equal(filterErr.status, 502);
  assert.equal(filterErr.headers.get("Cache-Control"), "private, no-store");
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

  const { favorites } = await issueLinks();
  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    ...linkEnv,
  };

  const res1 = await worker.fetch(new Request(favorites), env);
  assert.equal(res1.status, 200);
  assert.deepEqual(observedFilters[0], { property: "已收藏", checkbox: { equals: true } });

  currentView = { data_source_id: "excerpts-source", filter: { property: "原文语言", select: { equals: "中文" } } };
  const res2 = await worker.fetch(new Request(favorites), env);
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
  const { favorites } = await issueLinks();
  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    ...linkEnv,
  };

  const first = await worker.fetch(new Request(`${favorites}&limit=1`), env);
  assert.equal(first.status, 200);
  const page1 = await first.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.ok(page1.nextCursor);
  const second = await worker.fetch(new Request(`${favorites}&cursor=${page1.nextCursor}&limit=1`), env);
  assert.equal(second.status, 200);
  const page2 = await second.json<PublicCursorPage<PublicFavoriteItem>>();
  assert.equal(page2.items[0]?.code, shareCode(2));

  t.mock.method(console, "error", () => {});
  upstreamCursor = "z".repeat(1025);
  const invalidUpstream = await worker.fetch(new Request(`${favorites}&limit=1`), env);
  assert.equal(invalidUpstream.status, 502);
});

test("public highlights API uses keyset cursor pagination with tie-breaking, safe fields, and no shared caching", async t => {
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

  const { highlights } = await issueLinks();
  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "secret-notion-token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "excerpts-source",
    ...linkEnv,
  };

  // Page 1 (limit=2): gets #4 (12-03) and #3 (12-02, larger id).
  const res1 = await worker.fetch(new Request(`${highlights}&limit=2`), env);
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get("Cache-Control"), "private, no-store");
  assert.equal(res1.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
  assert.equal(res1.headers.get("Cache-Tag"), null);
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
  assert.equal(page1.items[0]?.shareUrl, `${origin}/s/${shareCode(99)}`);
  assert.equal(page1.items[1]?.id, "00000000-0000-4000-8000-000000000003");
  assert.equal(page1.items[1]?.field, "terms");
  assert.equal(page1.items[1]?.article?.title, "译文标题 10");
  assert.equal(page1.hasMore, true);
  assert.ok(page1.nextCursor);

  // Page 2 (limit=2): tie-breaks on same created_at and returns #2 then #1.
  const res2 = await worker.fetch(new Request(`${highlights}&cursor=${page1.nextCursor!}&limit=2`), env);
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
  const emptyRes = await worker.fetch(new Request(highlights), env);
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

  const { favorites, highlights, wordbook } = await issueLinks();
  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    ...linkEnv,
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

  for (const path of [favorites, highlights, wordbook]) {
    const options = await worker.fetch(new Request(path, { method: "OPTIONS" }), env);
    assert.equal(options.status, 204);
    assert.equal(options.headers.get("Access-Control-Allow-Origin"), "*");
    assert.equal(options.headers.get("Access-Control-Allow-Methods"), "GET, HEAD, OPTIONS");
    assert.equal(options.headers.get("Access-Control-Allow-Headers"), "If-None-Match");
    assert.equal(options.headers.get("Cache-Control"), "private, no-store");

    const post = await worker.fetch(new Request(path, { method: "POST" }), env);
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("Allow"), "GET, HEAD, OPTIONS");

    for (const [headerName, headerValue] of forbiddenHeaders) {
      const rejected = await worker.fetch(new Request(path, { headers: { [headerName]: headerValue } }), env);
      assert.equal(rejected.status, 400, `${headerName} must be rejected`);
      assert.equal(rejected.headers.get("Cache-Control"), "private, no-store");
    }

    for (const badQuery of badQueries) {
      const bad = await worker.fetch(new Request(path + "&" + badQuery.slice(1)), env);
      assert.equal(bad.status, 400, `${badQuery} should return 400`);
      assert.equal(bad.headers.get("Cache-Control"), "private, no-store");
    }

    // HEAD error responses must have an empty body per RFC 9110 §9.3.2.
    const headBad = await worker.fetch(new Request(path + "&foo=bar", { method: "HEAD" }), env);
    assert.equal(headBad.status, 400);
    assert.equal(await headBad.text(), "");

    const headMissingConfig = await worker.fetch(new Request(path, { method: "HEAD" }), { ...env, FAVORITE_SESSION_SECRET: "short" });
    assert.equal(headMissingConfig.status, 503);
    assert.equal(await headMissingConfig.text(), "");

    // Invalid PUBLIC_ORIGIN fails closed with 503.
    const badOrigin = await worker.fetch(new Request(path), { ...env, PUBLIC_ORIGIN: "https://example.com/extra-path" });
    assert.equal(badOrigin.status, 403);
  }

  assert.equal((await worker.fetch(new Request(favorites), { ...env, NOTION_EXCERPTS_FAVORITES_VIEW_ID: undefined })).status, 503);
  assert.equal((await worker.fetch(new Request(highlights), { ...env, HIGHLIGHTS_DB: undefined })).status, 503);
  assert.equal(fetchCalls, 0, "no invalid request ever reached Notion");
});

test("favorite and highlight writes authenticate and report post-commit read failures", async t => {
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
    ...linkEnv,
    FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) },
  };

  // Obtain CSRF cookie & token.
  const csrfRes = await worker.fetch(new Request(`${origin}/read/favorite/${code}`, { headers: { Accept: "application/json" } }), env);
  const { csrf } = await csrfRes.json<{ csrf: string }>();
  const csrfCookie = csrfRes.headers.get("set-cookie")!.split(";")[0]!;

  const unauthorized = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: csrfCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "1", pin: "999999" }),
    }),
    env,
  );
  assert.equal(unauthorized.status, 401);

  const favRes = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: csrfCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "1", pin: "012345" }),
    }),
    env,
  );
  assert.equal(favRes.status, 200);
  const sessionCookie = favRes.headers.get("set-cookie")!.split(";")[0]!;

  const createHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, field: "original", start: "0", end: "2", quote: "甲乙" }),
    }),
    env,
  );
  assert.equal(createHl.status, 200);
  const created = await createHl.json<{ highlight: { id: string } }>();

  const relocateHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, action: "relocate", id: created.highlight.id, field: "original", start: "2", end: "4", quote: "丙丁" }),
    }),
    env,
  );
  assert.equal(relocateHl.status, 200);

  const deleteHl = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, action: "delete", id: created.highlight.id }),
    }),
    env,
  );
  assert.equal(deleteHl.status, 200);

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
  );
  assert.equal(failedRead.status, 502);

  const unfavorite = await worker.fetch(
    new Request(`${origin}/read/favorite/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${csrfCookie}; ${sessionCookie}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, favorite: "0" }),
    }),
    env,
  );
  assert.equal(unfavorite.status, 200);
});

test("open APIs return uncached 502 when upstream fails and omit body on HEAD", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("upstream down", { status: 503 })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  t.mock.method(console, "error", () => {});
  const { favorites } = await issueLinks();
  const env = {
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
    ...linkEnv,
  };
  const response = await worker.fetch(new Request(favorites), env);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");

  const headFail = await worker.fetch(new Request(favorites, { method: "HEAD" }), env);
  assert.equal(headFail.status, 502);
  assert.equal(await headFail.text(), "");
});

test("public wordbook appends bounded contexts, preserves case and supports authenticated paging, search and removal", async t => {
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
  const env = { HIGHLIGHTS_DB: db, NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: secret, FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) }, PUBLIC_ORIGIN: origin, COLLECTION_LINK_SECRET: linkEnv.COLLECTION_LINK_SECRET };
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
  const post = (changes: Record<string, string> = {}, session = "", site = origin) => worker.fetch(new Request(path, { method: "POST", headers: { Origin: site, Cookie: cookie + "; " + session, Accept: "application/json" }, body: new URLSearchParams({ ...save, ...changes }) }), env);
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
  assert.equal(sql.prepare("SELECT id FROM highlights").get(), undefined);
  const { wordbook: base } = await issueLinks();
  const read = (suffix = "", init?: RequestInit) => worker.fetch(new Request(base + suffix.replace("?", "&"), init), { HIGHLIGHTS_DB: db, ...linkEnv });
  const list = await read();
  assert.equal(list.status, 200);
  assert.equal(list.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(list.headers.get("Cache-Tag"), null);
  const result = await list.json<PublicCursorPage<import("../src/reader/wordbook.ts").SavedWord>>();
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.deepEqual(saved, { ok: true, favorite: true, saved: true, added: 1, wordIds: [item.id] });
  assert.equal(item.head, "Rain");
  assert.equal(item.lang, "en");
  assert.equal(item.text, "Rain fell.");
  assert.equal(item.gloss, "");
  assert.equal(item.shareUrl, origin + "/s/" + code);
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
  assert.equal((await read("?limit=20")).status, 200);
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
  const lookup = (data: Record<string, string>) => worker.fetch(new Request(origin + "/api/wordbook", { method: "POST", headers: { Origin: origin, Cookie: session }, body: new URLSearchParams(data) }), env);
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
});

test("vocabulary migration keeps the old translation, source and timestamp without deriving neighboring text", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());
  sql.exec(readFileSync("migrations/0005_wordbook.sql", "utf8"));
  const insert = sql.prepare("INSERT INTO wordbook VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  insert.run("ambiguous", '["en","rain"]', 43, "original", "en", "rain", "rain", "", "", "", "雨", "rain and rain", "", "2026-11-01T00:00:00.000Z");
  insert.run("legacy", '["en","turn down"]', 42, "original", "en", "turn down", "turned down", "ipa", "", "短语动词", "拒绝", "She turned down the offer.", "她拒绝了提议。", "2026-12-01T00:00:00.000Z");
  sql.exec(readFileSync("migrations/0006_wordbook_contexts.sql", "utf8"));
  const response = await worker.fetch(new Request((await issueLinks()).wordbook), { HIGHLIGHTS_DB: db, FAVORITE_SESSION_SECRET: secret, PUBLIC_ORIGIN: origin, COLLECTION_LINK_SECRET: linkEnv.COLLECTION_LINK_SECRET });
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

test("retired public URLs never redirect or read a collection, even with a valid key", async () => {
  const links = await issueLinks();
  for (const [scope, link] of Object.entries(links)) {
    for (const suffix of ["", new URL(link).search, "?limit=20"]) {
      for (const method of ["GET", "HEAD", "POST", "OPTIONS"]) {
        const response = await worker.fetch(new Request(origin + "/api/public/" + scope + suffix, { method, headers: { "If-None-Match": "*" } }), linkEnv);
        assert.equal(response.status, 410);
        assert.equal(response.headers.get("Location"), null);
        assert.match(response.headers.get("Cache-Control") || "", /no-store/);
        assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
        assert.equal(response.headers.get("ETag"), null);
        assert.ok(!(await response.text()).includes("?key="));
      }
    }
  }
  const misplaced = await worker.fetch(new Request(origin + "/kindle/settings" + new URL(links.wordbook).search), linkEnv);
  assert.equal(misplaced.status, 400);
  assert.equal(misplaced.headers.get("Location"), null);
});

test("anonymous collection reads never reach a data store, including reader aliases", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());
  sql.exec(readFileSync("migrations/0005_wordbook.sql", "utf8"));
  sql.exec(readFileSync("migrations/0006_wordbook_contexts.sql", "utf8"));
  const env = {
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "test",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "test",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "test",
    ...linkEnv,
    FAVORITE_PIN: "654321",
    FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) },
  };
  const reads = t.mock.method(db, "prepare");
  let fetched = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetched++;
    throw new Error("Unexpected upstream read");
  });
  for (const scope of ["wordbook", "highlights", "favorites"]) {
    for (const method of ["GET", "HEAD"]) {
      for (const suffix of ["", "?key=", "?key=invalid", "?key=" + "a".repeat(43)]) {
        const response = await worker.fetch(new Request(origin + "/api/collections/" + scope + suffix, { method, headers: { "If-None-Match": "*" } }), env);
        assert.equal(response.status, 403, scope);
        assert.match(response.headers.get("Cache-Control") || "", /no-store/);
        assert.equal(response.headers.has("Location"), false);
        assert.equal(response.headers.has("ETag"), false);
        if (method === "HEAD") assert.equal(await response.text(), "");
      }
    }
  }
  for (const query of ["tab=likes", "category=favorites", "tab=highlights", "category=highlights"]) {
    const response = await worker.fetch(new Request(origin + "/api/read?" + query), env);
    assert.equal(response.status, 401, query);
    assert.match(response.headers.get("Cache-Control") || "", /no-store/);
  }
  const lookup = new Request(origin + "/api/wordbook", { method: "POST", headers: { Origin: origin }, body: new URLSearchParams() });
  assert.equal((await worker.fetch(lookup, env)).status, 401);
  assert.equal(fetched, 0);
  assert.equal(reads.mock.callCount(), 0);
});

test("only an authenticated account can copy links and rotation invalidates existing links without changing the login", async t => {
  const { db, sql } = highlightsDatabase();
  t.after(() => sql.close());
  const env = { ...linkEnv, HIGHLIGHTS_DB: db };
  const cookie = await loginCookie(origin, env);
  const endpoint = origin + "/api/collection-links";
  const issue = (site: string, session: string) => worker.fetch(new Request(endpoint, { method: "POST", headers: { Origin: site, Cookie: session } }), env);
  assert.equal((await issue(origin, "")).status, 401);
  const issuance = { method: "POST", headers: { Origin: origin, Cookie: cookie } };
  // workerd may expose an empty stream even for a POST sent without a payload.
  assert.equal((await worker.fetch(new Request(endpoint, { ...issuance, body: "" }), env)).status, 200);
  assert.equal((await worker.fetch(new Request(endpoint + "?scope=all", issuance), env)).status, 400);
  assert.equal((await worker.fetch(new Request(endpoint, { ...issuance, body: "unused" }), env)).status, 400);
  assert.equal((await worker.fetch(new Request(endpoint, issuance), { ...env, PUBLIC_ORIGIN: "https://elsewhere.test" })).status, 503);
  assert.equal((await issue("https://other.example", cookie)).status, 403);
  assert.equal((await worker.fetch(new Request(endpoint, { headers: { Cookie: cookie } }), env)).status, 405);
  const links = await issueLinks();
  assert.deepEqual(links, await issueLinks());
  for (const [scope, url] of Object.entries(links)) {
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, origin + "/api/collections/" + scope);
    assert.match(parsed.search, /^\?key=[a-f0-9]{64}$/);
    const other = scope === "highlights" ? "wordbook" : "highlights";
    for (const [target, status] of [
      [url.replace(origin, "https://elsewhere.test"), 403],
      [url + "&cursor=" + "a".repeat(4096), 400],
      [url.replace(scope, other), 403],
      [url.split("?")[0]!, 403],
      [url + "&key=another", 400],
      [url + "&%6bey=duplicate", 400],
    ] as const) {
      const result = await worker.fetch(new Request(target, { headers: { Cookie: cookie } }), env);
      assert.equal(result.status, status);
      assert.ok(!(await result.text()).includes(parsed.searchParams.get("key")!));
    }
  }
  env.COLLECTION_LINK_SECRET = "cd".repeat(32);
  const updated = await issue(origin, cookie);
  assert.equal(updated.status, 200);
  const fresh = (await updated.json<{ links: typeof links }>()).links;
  for (const url of Object.values(links)) assert.equal((await worker.fetch(new Request(url), env)).status, 403);
  assert.notEqual(fresh.highlights, links.highlights);
  env.COLLECTION_LINK_SECRET = "";
  assert.equal((await issue(origin, cookie)).status, 503);
  assert.equal((await worker.fetch(new Request(fresh.wordbook), env)).status, 403);
});

test("collection links on the custom domain and the Worker stay bound to the issuing origin", async t => {
  const primary = "https://my-cloudflare.lichcode.workers.dev";
  const alias = "https://chui.dev";
  const { db, sql } = highlightsDatabase();
  sql.exec(readFileSync("migrations/0005_wordbook.sql", "utf8"));
  sql.exec(readFileSync("migrations/0006_wordbook_contexts.sql", "utf8"));
  t.after(() => sql.close());
  const env = {
    ...linkEnv,
    PUBLIC_ORIGIN: primary,
    COLLECTION_LINK_ALIAS: alias,
    HIGHLIGHTS_DB: db,
    NOTION_TOKEN: "token",
    NOTION_EXCERPTS_DATA_SOURCE_ID: "source",
    NOTION_EXCERPTS_FAVORITES_VIEW_ID: "fav-view",
  };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).includes("/views/fav-view")) return Response.json({ data_source_id: "source" });
    return Response.json({ results: [excerptPage(1)], has_more: false, next_cursor: null });
  });
  const previous = await issueLinks({ ...linkEnv, PUBLIC_ORIGIN: primary });
  assert.deepEqual(await issueLinks(env), previous);
  const custom = await issueLinks(env, alias);
  for (const [site, links, other] of [
    [primary, previous, alias],
    [alias, custom, primary],
  ] as const) {
    for (const [scope, url] of Object.entries(links)) {
      assert.equal(new URL(url).origin, site);
      const response = await worker.fetch(new Request(url), env);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("Cache-Control")!, /private, no-store/);
      if (scope === "favorites") {
        const { items } = await response.json<{ items: PublicFavoriteItem[] }>();
        assert.equal(new URL(items[0]!.shareUrl).origin, site);
      }
      assert.equal((await worker.fetch(new Request(url.replace(site, other)), env)).status, 403);
    }
  }
  async function issue(site: string, from = site, config = env) {
    const cookie = await loginCookie(site, config);
    return worker.fetch(new Request(site + "/api/collection-links", { method: "POST", headers: { Origin: from, Cookie: cookie } }), config);
  }
  assert.equal((await issue(alias, primary)).status, 403);
  assert.equal((await issue("https://other.chui.dev")).status, 503);
  assert.equal((await issue(alias, alias, { ...env, PUBLIC_ORIGIN: "http://127.0.0.1:8799" })).status, 503);
  assert.equal((await issue("http://chui.dev", "http://chui.dev", { ...env, COLLECTION_LINK_ALIAS: "http://chui.dev" })).status, 503);
});
