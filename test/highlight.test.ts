import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import test from "node:test";
import { logger } from "@sentry/core";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import worker from "../src/index.ts";
import { shareCode } from "../src/server/share-code.ts";
import type { ReaderArticle, ReaderList, ResolvedHighlight } from "../src/reader/data.ts";
import { renderMarkdown } from "../src/reader/markdown-elements.ts";
import { articleQuery, validateArticleSearch } from "../src/reader/queries.ts";
import { listKey, reconcileArticleOnError, removeHighlightFromListCaches, revalidateReader, applyArticleResult } from "../src/reader/reader-cache.ts";
import { submitReaderAction } from "../src/reader/submit-action.ts";
import { ReaderError } from "../src/reader/request.ts";

const origin = "https://example.com",
  code = shareCode(42),
  pageId = "408e75a1-639c-8152-ab6f-f35a59ab2d27";
const url = `${origin}/read/highlight/${code}`;
const page = {
  id: pageId,
  url: `https://notion.so/${pageId}`,
  properties: {
    ID: { type: "unique_id", unique_id: { number: 42 } },
    标题: { type: "rich_text", rich_text: [{ plain_text: "测试" }] },
    原文语言: { type: "select", select: { name: "英文" } },
    正文翻译: { type: "rich_text", rich_text: [{ plain_text: "甲 重复乙<br>丙重复丁<script>" }] },
    正文: { type: "rich_text", rich_text: [{ plain_text: "Original text" }] },
    专有名词与术语: { type: "rich_text", rich_text: [{ plain_text: "API。释义。" }] },
  },
};
function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("migrations/0001_highlights.sql", "utf8"));
  sql.exec(readFileSync("migrations/0002_highlight_terms.sql", "utf8"));
  sql.exec(readFileSync("migrations/0003_highlight_length.sql", "utf8"));
  const db = {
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

test("the paragraph length migration keeps existing highlights and accepts longer paragraphs", t => {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(readFileSync("migrations/0001_highlights.sql", "utf8"));
  sql.exec(readFileSync("migrations/0002_highlight_terms.sql", "utf8"));
  const insert = "INSERT INTO highlights (id,excerpt_number,excerpt_page_id,field,start,\"end\",quote,prefix,suffix,body_hash,created_at) VALUES (?,1,'page','translation',0,?,?,'','','hash','now')";
  sql.prepare(insert).run("old", 2, "原文");
  sql.exec(readFileSync("migrations/0003_highlight_length.sql", "utf8"));
  sql.prepare(insert).run("long", 1000, "字".repeat(1000));
  assert.equal((sql.prepare("SELECT count(*) AS count FROM highlights").get() as { count: number }).count, 2);
});

test("highlight writes reuse PIN and CSRF, validate text and expose private data through the article API", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  let activePage = structuredClone(page);
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [activePage] });
    if (String(input).includes("/views/")) return Response.json({ data_source_id: "source" });
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { HIGHLIGHTS_DB: db, NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", NOTION_EXCERPTS_VIEW_ID: "view", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const get = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  assert.equal(get.status, 200);
  const token = ((await get.json()) as { csrf: string }).csrf;
  const cookie = get.headers.get("set-cookie")!.split(";")[0]!;
  function post(changes: Record<string, string> = {}, requestOrigin = origin, session = "") {
    return worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: requestOrigin, Cookie: [cookie, session].filter(Boolean).join("; "), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf: token, field: "translation", start: "5", end: "7", quote: "重复", ...changes }),
      }),
      env,
    );
  }
  assert.equal((await post({}, "https://evil.example")).status, 403);
  assert.equal((await post({ csrf: "0".repeat(64) })).status, 403);
  assert.equal((await post({ pin: "012345", quote: " ".repeat(70000) })).status, 403);
  assert.equal((await post()).status, 401);
  assert.equal((await post({ pin: "999999" })).status, 401);
  assert.equal((await post({ pin: "012345", quote: "伪造" })).status, 409);
  assert.equal((await post({ pin: "012345", field: "invalid" })).status, 400);
  const saved = await post({ pin: "012345" });
  assert.equal(saved.status, 200);
  assert.match(saved.headers.get("set-cookie") || "", /__Host-read-session=/);
  const session = saved.headers.get("set-cookie")!.split(";")[0]!;
  const value = (await saved.json()) as { highlight: { id: string }; highlights: Array<{ id: string }> };
  assert.ok(value.highlight.id);
  assert.equal(value.highlights[0]?.id, value.highlight.id);
  const duplicate = await post({ pin: "012345" });
  assert.equal(((await duplicate.json()) as { highlight: { id: string } }).highlight.id, value.highlight.id);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 1);
  const terms = await post({ field: "terms", start: "0", end: "4", quote: "API。", pin: "012345" }, origin, session);
  assert.equal(terms.status, 200, "the glossary can be highlighted");
  assert.equal((sql.prepare("SELECT field FROM highlights WHERE field='terms'").get() as { field: string }).field, "terms");
  const original = await post({ action: "highlight", field: "original", start: "0", end: "8", quote: "Original" }, origin, session);
  assert.equal(original.status, 200);
  const injection = await post({ start: "8", end: "16", quote: "<script>" }, origin, session);
  assert.equal(injection.status, 200);
  const readApi = await worker.fetch(new Request(`${origin}/api/r/${code}`), env);
  const article = await readApi.json<import("../src/reader/data.ts").ReaderArticle>();
  assert.equal(readApi.headers.get("cache-control"), "public, max-age=300, must-revalidate");
  const revalidatedApi = await worker.fetch(new Request(`${origin}/api/r/${code}?_=1`), env);
  assert.equal(revalidatedApi.headers.get("cache-control"), "no-store");
  const noCacheHeaderApi = await worker.fetch(new Request(`${origin}/api/r/${code}`, { headers: { "Cache-Control": "no-cache" } }), env);
  assert.equal(noCacheHeaderApi.headers.get("cache-control"), "no-store");
  const listApi = await worker.fetch(new Request(`${origin}/api/read`), env);
  assert.equal(listApi.headers.get("cache-control"), "public, max-age=300, must-revalidate");
  const revalidatedListApi = await worker.fetch(new Request(`${origin}/api/read?_=1`), env);
  assert.equal(revalidatedListApi.headers.get("cache-control"), "no-store");
  assert.ok(article.body.some(paragraph => paragraph.quote.includes("<script>")));
  assert.ok(article.actions?.highlights.some(mark => mark.id === value.highlight.id));
  const shareApi = await worker.fetch(new Request(`${origin}/api/s/${code}`), env);
  const shared = await shareApi.json<import("../src/reader/data.ts").ReaderArticle>();
  assert.deepEqual(shared.body, article.body);
  assert.equal(shared.actions, null);
  assert.deepEqual(shared.original, []);
  assert.deepEqual(shared.terms, []);
  activePage.properties["正文翻译"].rich_text[0]!.plain_text = "甲 重复乙";
  const changedDetail = await worker.fetch(new Request(`${origin}/api/r/${code}`), env);
  const changedArticle = await changedDetail.json<import("../src/reader/data.ts").ReaderArticle>();
  assert.ok(!changedArticle.actions?.highlights.some(mark => mark.id === value.highlight.id));
  activePage.properties["正文翻译"].rich_text[0]!.plain_text = "## 标题\n\n这是 **重点** 和 [链接](https://example.com)。\n\n```\n第一行\n\n第二行\n```";
  const markdownResponse = await worker.fetch(new Request(`${origin}/api/r/${code}`), env);
  const markdownArticle = await markdownResponse.json<import("../src/reader/data.ts").ReaderArticle>();
  assert.equal(markdownArticle.body[0]!.quote, "标题");
  assert.equal(markdownArticle.body[1]!.quote, "这是 重点 和 链接。");
  assert.equal(markdownArticle.body[2]!.quote, "第一行\n\n第二行\n");
  const formatted = markdownArticle.body[1]!;
  const savedFormatted = await post({ start: String(formatted.start), end: String(formatted.end), quote: formatted.quote }, origin, session);
  assert.equal(savedFormatted.status, 200, "formatted paragraph uses rendered text for highlight offsets");
  const failedDb = {
    prepare() {
      throw new Error("D1 unavailable");
    },
  } as unknown as D1Database;
  // A database read failure must not take down the article.
  // The Promise chain below expects a prepared statement; use an asynchronous failure.
  const rejectedDb = {
    prepare() {
      return {
        bind() {
          return {
            all: async () => {
              throw new Error("D1 unavailable");
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  const oldError = console.error;
  console.error = () => {};
  try {
    for (const badDb of [failedDb, rejectedDb]) assert.equal((await worker.fetch(new Request(`${origin}/api/r/${code}`), { ...env, HIGHLIGHTS_DB: badDb })).status, 200);
  } finally {
    console.error = oldError;
  }
  assert.equal((await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), { ...env, HIGHLIGHTS_DB: undefined })).status, 503);
});

test("reader and share bodies render Notion links with the existing highlight offsets", async t => {
  const href = "https://example.com/docs(1)?mode=test&copy;=2";
  const fixture = {
    ...page,
    properties: {
      ...page.properties,
      正文翻译: {
        type: "rich_text",
        rich_text: [
          { plain_text: "前文 " },
          { plain_text: "手册 [1]", href },
          { plain_text: " 和 " },
          { plain_text: "危险链接", href: "javascript:alert(1)" },
          { plain_text: " 及 [Markdown](https://example.com/markdown)。\n\n```\n" },
          { plain_text: "代码里的标签", href: "https://example.com/code" },
          { plain_text: "\n```\n\n" },
          { plain_text: "参考" },
          { plain_text: "API", href },
          { plain_text: "说明" },
        ],
      },
      正文: { type: "rich_text", rich_text: [{ text: { content: "Original manual", link: { url: href } } }] },
    },
  };
  const originalFetch = globalThis.fetch;
  let includeLinks = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (!String(input).includes("/data_sources/source/query")) throw new Error(`unexpected fetch ${input}`);
    const properties = includeLinks
      ? fixture.properties
      : {
          ...fixture.properties,
          正文翻译: { ...fixture.properties["正文翻译"], rich_text: fixture.properties["正文翻译"].rich_text.map(({ plain_text }) => ({ plain_text })) },
          正文: { type: "rich_text", rich_text: [{ plain_text: "Original manual" }] },
        };
    return Response.json({ results: [{ ...fixture, properties }] });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source" };
  async function read(path: "r" | "s"): Promise<ReaderArticle> {
    const response = await worker.fetch(new Request(`${origin}/api/${path}/${code}`), env);
    assert.equal(response.status, 200);
    return response.json<ReaderArticle>();
  }
  const baseline = await read("r");
  includeLinks = true;
  const detail = await read("r");
  const quotes = (paragraphs: ReaderArticle["body"]) => paragraphs.map(({ quote, start, end }) => ({ quote, start, end }));
  assert.deepEqual(quotes(detail.body), quotes(baseline.body));
  assert.deepEqual(quotes(detail.original), quotes(baseline.original));
  const part = detail.body[0]!.parts[0]!;
  assert.ok("text" in part);
  const paragraph = part.markdown?.[0];
  assert.ok(paragraph?.type === "element");
  assert.deepEqual(
    paragraph.children.filter(node => node.type === "element" && node.tag === "a"),
    [
      { type: "element", tag: "a", href, children: [{ type: "text", text: "手册 [1]" }] },
      { type: "element", tag: "a", href: "https://example.com/markdown", children: [{ type: "text", text: "Markdown" }] },
    ],
  );
  assert.deepEqual(detail.body[1], baseline.body[1]);
  const appendix = detail.body[2]!;
  const appendixPart = appendix.parts[0]!;
  assert.equal(appendix.quote, "参考 API 说明");
  assert.ok("text" in appendixPart && appendixPart.markdown);
  assert.equal(renderToStaticMarkup(createElement("div", null, renderMarkdown(appendixPart.markdown))), '<div><p>参考 <a href="https://example.com/docs(1)?mode=test&amp;copy;=2">API</a> 说明</p></div>');
  const original = detail.original[0]!.parts[0]!;
  assert.ok("text" in original && original.markdown?.[0]?.type === "element");
  assert.deepEqual(original.markdown[0].children, [{ type: "element", tag: "a", href, children: [{ type: "text", text: "Original manual" }] }]);
  assert.deepEqual((await read("s")).body, detail.body);
});

test("explanations require authentication, verify the selection, and send the selection through 302.AI", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  const requests: Array<{ headers: Headers; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    if (String(input) === "https://api.302ai.cn/v1/responses") {
      requests.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "这段话的意思。" }] }] });
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key", NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const opened = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  const { csrf } = (await opened.json()) as { csrf: string };
  const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  function post(changes: Record<string, string> = {}, requestOrigin = origin, bindings = env, session = "") {
    return worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: requestOrigin, Cookie: [cookie, session].filter(Boolean).join("; "), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复", ...changes }),
      }),
      bindings,
    );
  }
  assert.equal((await post()).status, 401);
  assert.equal((await post({ pin: "012345" }, "https://evil.example")).status, 403);
  assert.equal((await post({ pin: "012345", quote: "伪造" })).status, 409);
  const unconfigured = await post({ pin: "012345" }, origin, { ...env, AI302_API_KEY: "" });
  assert.equal(unconfigured.status, 503);
  assert.deepEqual(await unconfigured.json(), { error: "解释暂不可用。" });
  assert.equal(requests.length, 0);
  assert.equal((await post({ action: "verify", pin: "999999" })).status, 401);
  const verification = await post({ action: "verify", pin: "012345" });
  assert.equal(verification.status, 200);
  const session = verification.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal(requests.length, 0, "PIN verification does not start an explanation");
  const response = await post({}, origin, env, session);
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { explanation: string }).explanation, "这段话的意思。");
  assert.equal(requests[0]!.headers.get("authorization"), "Bearer test-key");
  assert.equal(requests[0]!.body.model, "gpt-6-luna");
  assert.deepEqual(requests[0]!.body.reasoning, { effort: "low" });
  assert.equal(requests[0]!.body.store, false);
  assert.equal(requests[0]!.body.instructions, undefined);
  assert.match(String(requests[0]!.body.input), /文章标题：测试\n\n解释一下：重复/);
  assert.doesNotMatch(String(requests[0]!.body.input), /文章上下文|原文地址|甲 重复乙/);
  const disjointRanges = [
    { start: 0, end: 1, quote: "甲" },
    { start: 5, end: 7, quote: "重复" },
  ];
  const disjoint = await post({ pin: "012345", ranges: JSON.stringify(disjointRanges) });
  assert.equal(disjoint.status, 200);
  assert.match(String(requests[1]!.body.input), /解释一下：甲\n重复/);
  assert.equal((await post({ pin: "012345", ranges: JSON.stringify([{ start: 0, end: 1, quote: "伪" }]) })).status, 409);
  assert.equal((await post({ pin: "012345", ranges: JSON.stringify(disjointRanges.reverse()) })).status, 400);
  const original = await post({ field: "original", start: "0", end: "8", quote: "Original" }, origin, env, session);
  assert.equal(original.status, 200);
  assert.match(String(requests[2]!.body.input), /解释一下：Original/);
  assert.equal(requests.length, 3);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 0);
});

test("distant duplicate deletion leaves the saved highlight orphaned until the body is restored", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const unit = "甲乙丙丁首次观点戊己庚辛";
  const original = "前文" + unit + "隔".repeat(80) + unit + "后文";
  const fixture = structuredClone(page);
  fixture.properties.ID.unique_id.number = 44;
  fixture.properties["正文翻译"].rich_text[0]!.plain_text = original;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ results: [fixture] })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { HIGHLIGHTS_DB: db, NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const fixtureCode = shareCode(44);
  const endpoint = `${origin}/read/highlight/${fixtureCode}`;
  const opened = await worker.fetch(new Request(endpoint, { headers: { Accept: "application/json" } }), env);
  const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const { csrf } = (await opened.json()) as { csrf: string };
  const saved = await worker.fetch(
    new Request(endpoint, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, pin: "012345", field: "translation", start: "6", end: "10", quote: "首次观点" }) }),
    env,
  );
  assert.equal(saved.status, 200);
  const { highlight } = (await saved.json()) as { highlight: { id: string } };
  const stored = sql.prepare("SELECT prefix, suffix, body_hash FROM highlights WHERE id = ?").get(highlight.id) as { prefix: string; suffix: string; body_hash: string };
  assert.equal(stored.prefix, "前文甲乙丙丁");
  assert.equal(stored.suffix, "戊己庚辛" + "隔".repeat(28));
  assert.equal(stored.body_hash, "78780698edc0c9f27429d1ca0377a7464793d85537fd67d8313f6899ce80f4b2");
  const readDetail = async () => (await worker.fetch(new Request(`${origin}/api/r/${fixtureCode}`), env)).json<import("../src/reader/data.ts").ReaderArticle>();
  assert.ok((await readDetail()).actions?.highlights.some(mark => mark.id === highlight.id));
  fixture.properties["正文翻译"].rich_text[0]!.plain_text = "隔".repeat(80) + unit + "后文";
  assert.ok(!(await readDetail()).actions?.highlights.some(mark => mark.id === highlight.id));
  const list = await (await worker.fetch(new Request(`${origin}/api/read?tab=highlights`), env)).json<import("../src/reader/data.ts").ReaderList>();
  assert.equal(list.kind, "highlights");
  if (list.kind === "highlights") assert.equal(list.items.find(item => item.id === highlight.id)?.located, false);
  fixture.properties["正文翻译"].rich_text[0]!.plain_text = original;
  assert.ok((await readDetail()).actions?.highlights.some(mark => mark.id === highlight.id));
});

test("deleting a highlight reuses PIN and CSRF and cannot cross articles", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ results: [page] })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { HIGHLIGHTS_DB: db, NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const opened = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const { csrf } = (await opened.json()) as { csrf: string };
  const saved = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, pin: "012345", field: "translation", start: "5", end: "7", quote: "重复" }) }), env);
  assert.equal(saved.status, 200);
  const session = saved.headers.get("set-cookie")!.split(";")[0]!;
  const { highlight } = (await saved.json()) as { highlight: { id: string } };
  const otherId = "22222222-2222-4222-8222-222222222222";
  sql.prepare('INSERT INTO highlights (id, excerpt_number, excerpt_page_id, field, start, "end", quote, prefix, suffix, body_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(otherId, 43, pageId, "translation", 0, 1, "甲", "", "", "hash", "2026-01-01");
  function remove(id: string, changes: Record<string, string> = {}, requestOrigin = origin, cookieHeader = session) {
    return worker.fetch(new Request(url, { method: "POST", headers: { Origin: requestOrigin, Cookie: [cookie, cookieHeader].filter(Boolean).join("; "), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "delete", id, ...changes }) }), env);
  }
  assert.equal((await remove(highlight.id, {}, "https://evil.example", "")).status, 403);
  assert.equal((await remove(highlight.id, { csrf: "0".repeat(64) }, origin, "")).status, 403);
  assert.equal((await remove(highlight.id, {}, origin, "")).status, 401);
  assert.equal((await remove(highlight.id, { pin: "999999" }, origin, "")).status, 401);
  assert.equal((await remove("not-a-uuid")).status, 400);
  const foreign = await remove(otherId);
  assert.equal(foreign.status, 200);
  assert.equal(((await foreign.json()) as { deleted: boolean }).deleted, false);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights WHERE id=?").get(otherId) as { n: number }).n, 1);
  const removed = await remove(highlight.id, { pin: "012345" }, origin, "");
  assert.equal(removed.status, 200);
  assert.match(removed.headers.get("set-cookie") || "", /__Host-read-session=/);
  assert.equal(((await removed.json()) as { deleted: boolean }).deleted, true);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights WHERE id=?").get(highlight.id) as { n: number }).n, 0);
  const again = await remove(highlight.id);
  assert.equal(again.status, 200);
  assert.equal(((await again.json()) as { deleted: boolean }).deleted, false);
});

const sessionEnv = { NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
const disjointRanges = [
  { start: 0, end: 1, quote: "甲" },
  { start: 5, end: 7, quote: "重复" },
];

function seededRows(sql: DatabaseSync, count: number) {
  const insert = sql.prepare('INSERT INTO highlights (id,excerpt_number,excerpt_page_id,field,start,"end",quote,prefix,suffix,body_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  for (let index = 0; index < count; index++) insert.run(crypto.randomUUID(), 42, pageId, "translation", 10000 + index * 2, 10001 + index * 2, "字", "", "", "seed", "2026-01-01");
}

async function highlightSession(env: Parameters<typeof worker.fetch>[1]) {
  const opened = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const { csrf } = (await opened.json()) as { csrf: string };
  const verified = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "verify", pin: "012345" }) }), env);
  const session = verified.headers.get("set-cookie")!.split(";")[0]!;
  return { csrf, cookie: [cookie, session].filter(Boolean).join("; ") };
}

test("proxy errors expose safe reasons without logging or returning upstream prompt text or credentials", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const key = "private-302-key";
  const prompt = "private article and selection";
  const failures = [
    [500, "unknown", "解释服务暂不可用，请稍后再试。"],
    [401, "invalid_api_key", "AI 服务的凭证无效，请联系管理员。"],
    [403, "unsupported_country_region_territory", "AI 服务不支持当前地区。"],
    [402, null, "AI 服务额度不足，请联系管理员。"],
    [429, "insufficient_quota", "AI 服务额度不足，请联系管理员。"],
    [429, null, "AI 请求过于频繁，请稍后重试。"],
  ] as const;
  let failure: readonly [number, string | null, string] = failures[0];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    assert.equal(input, "https://api.302ai.cn/v1/responses");
    return Response.json({ error: { type: key, code: failure[1], err_code: prompt, message: key + prompt } }, { status: failure[0], headers: { "Request-Id": prompt } });
  });
  const consoleLog = t.mock.method(console, "error", () => {});
  const sentryLog = t.mock.method(logger, "error", () => {});
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: key };
  const { csrf, cookie } = await highlightSession(env);
  for (failure of failures) {
    const response = await worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复" }),
      }),
      env,
    );
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: failure[2] });
  }
  assert.equal(consoleLog.mock.callCount(), failures.length);
  assert.equal(sentryLog.mock.callCount(), failures.length);
  const logs = JSON.stringify([...consoleLog.mock.calls, ...sentryLog.mock.calls]);
  assert.ok(!logs.includes(key));
  assert.ok(!logs.includes(prompt));
});

test("token selections save one row per range and reject ranges that touch", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ results: [page] })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db };
  const { csrf, cookie } = await highlightSession(env);
  function post(body: Record<string, string>) {
    return worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, field: "translation", ...body }) }), env);
  }
  const saved = await post({ ranges: JSON.stringify(disjointRanges) });
  assert.equal(saved.status, 200);
  const first = (await saved.json()) as { highlights: Array<{ id: string }> };
  assert.equal(first.highlights.length, 2);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 2);
  const again = await post({ ranges: JSON.stringify(disjointRanges) });
  assert.equal(again.status, 200);
  const second = (await again.json()) as { highlights: Array<{ id: string }> };
  assert.deepEqual(second.highlights.map(mark => mark.id).sort(), first.highlights.map(mark => mark.id).sort());
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 2);
  assert.equal(
    (
      await post({
        ranges: JSON.stringify([
          { start: 0, end: 1, quote: "甲" },
          { start: 1, end: 3, quote: "重复" },
        ]),
      })
    ).status,
    400,
  );
  assert.equal((await post({ ranges: JSON.stringify([...disjointRanges].reverse()) })).status, 400);
  sql.exec("DELETE FROM highlights");
  assert.equal((await post({ ranges: JSON.stringify([disjointRanges[0]!]) })).status, 200);
  seededRows(sql, 198);
  assert.equal((await post({ ranges: JSON.stringify(disjointRanges) })).status, 200);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 200);
  sql.exec("DELETE FROM highlights");
  seededRows(sql, 199);
  assert.equal((await post({ ranges: JSON.stringify(disjointRanges) })).status, 429);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 199);
});

test("a multi-range highlight larger than 16KB is still accepted", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const fixture = structuredClone(page);
  fixture.properties["正文翻译"].rich_text[0]!.plain_text = "字".repeat(400);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ results: [fixture] })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db };
  const { csrf, cookie } = await highlightSession(env);
  const ranges = Array.from({ length: 150 }, (_, index) => ({ start: index * 2, end: index * 2 + 1, quote: `字${" ".repeat(100)}` }));
  const body = new URLSearchParams({ csrf, field: "translation", ranges: JSON.stringify(ranges) });
  assert.ok(body.toString().length > 16384);
  const saved = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body }), env);
  assert.equal(saved.status, 200);
  assert.equal(((await saved.json()) as { highlights: unknown[] }).highlights.length, 150);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 150);
});

test("saving an explanation writes one highlight per range before calling the model", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const requests: string[] = [];
  let fail = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    if (String(input) === "https://api.302ai.cn/v1/responses") {
      requests.push(String(JSON.parse(String(init?.body)).input));
      if (fail) return new Response("no", { status: 500 });
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "这段话的意思。" }] }] });
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key" };
  const { csrf, cookie } = await highlightSession(env);
  function post(changes: Record<string, string> = {}) {
    return worker.fetch(
      new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "explain", field: "translation", ranges: JSON.stringify(disjointRanges), save: "1", ...changes }) }),
      env,
    );
  }
  const oldError = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = oldError;
  });
  fail = true;
  assert.equal((await post()).status, 502);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 2);
  assert.equal(requests.length, 1);
  fail = false;
  const saved = await post();
  assert.equal(saved.status, 200);
  const value = (await saved.json()) as { explanation: string; highlights: unknown[] };
  assert.equal(value.explanation, "这段话的意思。");
  assert.equal(value.highlights.length, 2);
  assert.match(requests[1]!, /解释一下：甲\n重复/);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 2);
  assert.equal(requests.length, 2);
  sql.exec("DELETE FROM highlights");
  seededRows(sql, 200);
  requests.length = 0;
  assert.equal((await post()).status, 429);
  assert.equal(requests.length, 0);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 200);
});

test("retired original matching rejects proxy and direct requests without saving highlights", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key", OPENAI_API_KEY: "official-key" };
  const { csrf, cookie } = await highlightSession(env);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ results: [page] }));
  for (const [provider, direct] of [
    ["ai302", "0"],
    ["openai", "1"],
  ]) {
    const response = await worker.fetch(
      new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "original", field: "translation", start: "0", end: "1", quote: "甲", save: "1", provider, direct }) }),
      env,
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "操作无效。" });
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 0);
});

test("aborting the client stops an explanation before the 60s upstream timeout", { timeout: 5_000 }, async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  let upstream: AbortSignal | undefined;
  let started = () => {};
  const upstreamStarted = new Promise<void>(resolve => {
    started = resolve;
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    if (String(input) === "https://api.302ai.cn/v1/responses") {
      upstream = init?.signal ?? undefined;
      started();
      const signal = init?.signal;
      return new Promise((_resolve, reject) => {
        const giveUp = setTimeout(() => reject(new Error("upstream was not aborted")), 2_000);
        const fail = () => {
          clearTimeout(giveUp);
          const reason = signal?.reason;
          reject(reason instanceof Error ? reason : new DOMException("The operation was aborted.", "AbortError"));
        };
        if (!signal) {
          clearTimeout(giveUp);
          reject(new Error("explanation fetch has no abort signal"));
          return;
        }
        if (signal.aborted) fail();
        else signal.addEventListener("abort", fail, { once: true });
      });
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key", NOTION_TOKEN: "token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source", FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const opened = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  const { csrf } = (await opened.json()) as { csrf: string };
  const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const headers = { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" };
  const saved = await worker.fetch(new Request(url, { method: "POST", headers, body: new URLSearchParams({ csrf, pin: "012345", field: "translation", start: "5", end: "7", quote: "重复" }) }), env);
  assert.equal(saved.status, 200);
  const session = saved.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 1);
  const controller = new AbortController();
  const pending = worker.fetch(new Request(url, { method: "POST", signal: controller.signal, headers: { ...headers, Cookie: [cookie, session].join("; ") }, body: new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复" }) }), env);
  await upstreamStarted;
  assert.equal(upstream?.aborted, false);
  const began = Date.now();
  controller.abort();
  const response = await pending;
  assert.ok(Date.now() - began < 1_500, "aborted explanation waited for the upstream timeout");
  assert.equal(response.status, 499);
  assert.equal(upstream?.aborted, true);
  assert.equal((upstream?.reason as { name?: string } | undefined)?.name, "AbortError");
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 1);
});

test("explanation context is the current paragraph with its neighbors, or only the neighbors", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const article = structuredClone(page);
  article.properties["正文翻译"].rich_text[0]!.plain_text = "一段<br><br>二段<br><br>三段<br><br>四段<br><br>五段<br><br>六段<br><br>七段";
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [article] });
    if (String(input) === "https://api.302ai.cn/v1/responses") {
      requests.push(String(JSON.parse(String(init?.body)).input));
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "意思。" }] }] });
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key" };
  const { csrf, cookie } = await highlightSession(env);
  function post(body: Record<string, string>) {
    return worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "explain", field: "translation", ...body }) }), env);
  }
  const word = await post({ ranges: JSON.stringify([{ start: 6, end: 7, quote: "四" }]), save: "1", context: "paragraph" });
  assert.equal(word.status, 200);
  assert.equal(requests[0], "文章标题：测试\n上下文：\n三段\n\n四段\n\n五段\n\n解释一下：四");
  const firstWord = await post({ ranges: JSON.stringify([{ start: 0, end: 1, quote: "一" }]), context: "paragraph" });
  assert.equal(firstWord.status, 200);
  assert.equal(requests[1], "文章标题：测试\n上下文：\n一段\n\n二段\n\n解释一下：一");
  const lastWord = await post({ ranges: JSON.stringify([{ start: 12, end: 13, quote: "七" }]), context: "paragraph" });
  assert.equal(lastWord.status, 200);
  assert.equal(requests[2], "文章标题：测试\n上下文：\n六段\n\n七段\n\n解释一下：七");
  const paragraph = await post({ ranges: JSON.stringify([{ start: 6, end: 8, quote: "四段" }]), context: "around" });
  assert.equal(paragraph.status, 200);
  assert.equal(requests[3], "文章标题：测试\n上下文：\n三段\n\n五段\n\n解释一下：四段");
  const first = await post({ ranges: JSON.stringify([{ start: 0, end: 2, quote: "一段" }]), context: "around" });
  assert.equal(first.status, 200);
  assert.equal(requests[4], "文章标题：测试\n上下文：\n二段\n\n解释一下：一段");
  const last = await post({ ranges: JSON.stringify([{ start: 12, end: 14, quote: "七段" }]), context: "around" });
  assert.equal(last.status, 200);
  assert.equal(requests[5], "文章标题：测试\n上下文：\n六段\n\n解释一下：七段");
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 1);
});

test("revalidated article queries bypass both browser and edge caches", async t => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ input: string; cache?: RequestCache }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input: String(input), cache: init?.cache });
    return Response.json({ ok: true });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const targetCode = shareCode(77);
  const query = articleQuery(targetCode, false, "reading", 1);
  await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.equal(calls[0]?.input, `/api/r/${targetCode}`);
  assert.equal(calls[0]?.cache, undefined);

  revalidateReader(targetCode);
  await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.match(calls[1]?.input ?? "", new RegExp(`^/api/r/${targetCode}\\?_=\\d+$`));
  assert.equal(calls[1]?.cache, "no-store");
});

test("requestJson wraps network failures and malformed JSON responses in ReaderError", async t => {
  const originalFetch = globalThis.fetch;
  let mode: "network" | "malformed" = "network";
  globalThis.fetch = (async () => {
    if (mode === "network") throw new TypeError("Failed to fetch");
    return new Response("<html>not json</html>", { status: 200, headers: { "Content-Type": "text/html" } });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const query = articleQuery(shareCode(80), false, "all", 1);
  await assert.rejects(
    async () => await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined }),
    (error: unknown) => error instanceof ReaderError && error.status === 0 && error.message === "暂时无法读取，请稍后重试。",
  );

  mode = "malformed";
  await assert.rejects(
    async () => await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined }),
    (error: unknown) => error instanceof ReaderError && error.status === 200 && error.message === "暂时无法读取，请稍后重试。",
  );
});

test("explanation upstream timeouts return retryable 504 JSON errors", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const originalFetch = globalThis.fetch;
  let stage: "fetch" | "body" | "error body" = "fetch";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    if (String(input) === "https://api.302ai.cn/v1/responses") {
      if (stage === "fetch") throw new DOMException("The operation timed out.", "TimeoutError");
      return {
        ok: stage !== "error body",
        status: stage === "error body" ? 500 : 200,
        headers: new Headers(),
        async json() {
          throw new DOMException("The operation timed out.", "TimeoutError");
        },
      } as unknown as Response;
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "test-key" };
  const { csrf, cookie } = await highlightSession(env);
  for (const mode of ["fetch", "body", "error body"] as const) {
    stage = mode;
    const explainResponse = await worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复" }),
      }),
      env,
    );
    assert.equal(explainResponse.status, 504);
    assert.deepEqual(await explainResponse.json(), { error: "解释超时，请重试。" });
  }
});

test("throwing sessionStorage getter falls back to in-memory revalidation without crashing", async t => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const originalFetch = globalThis.fetch;
  const calls: Array<{ input: string; cache?: RequestCache }> = [];
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input: String(input), cache: init?.cache });
    return Response.json({ ok: true });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalDescriptor) Object.defineProperty(globalThis, "sessionStorage", originalDescriptor);
    else delete (globalThis as Record<string, unknown>).sessionStorage;
  });

  const targetCode = shareCode(78);
  const query = articleQuery(targetCode, false, "all", 1);
  await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.equal(calls[0]?.input, `/api/r/${targetCode}`);

  assert.doesNotThrow(() => revalidateReader(targetCode));
  await query.queryFn!({ client: undefined as never, queryKey: query.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.match(calls[1]?.input ?? "", new RegExp(`^/api/r/${targetCode}\\?_=\\d+$`));
  assert.equal(calls[1]?.cache, "no-store");
});

test("applyArticleResult cancels in-flight inactive prefetches and refetches active queries without blocking", async t => {
  const targetCode = shareCode(79);
  const mark: ResolvedHighlight = { id: "11111111-1111-4111-8111-111111111111", field: "translation", start: 0, end: 2 };
  const articleSnapshot = (highlights: ResolvedHighlight[]): ReaderArticle => ({
    item: { code: targetCode, title: "测试", titleLang: "zh-CN", source: "", author: "" },
    lang: "zh-CN",
    originalLang: "en",
    originalTitle: "",
    originalUrl: null,
    publisher: "",
    chapter: "",
    date: "",
    body: [{ parts: [{ text: "测试内容" }], quote: "测试内容", start: 0, end: 4 }],
    field: "translation",
    original: [],
    terms: [],
    actions: { favorite: false, notionUrl: "https://notion.so/test", highlightsEnabled: true, highlights, unlocatedHighlights: [] },
  });

  const originalFetch = globalThis.fetch;
  let serverHighlights: ResolvedHighlight[] = [];
  const activeRefetches: Array<{ url: string; cache?: RequestCache }> = [];
  const pendingResponses: Array<{ resolve: () => void; signal?: AbortSignal | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestUrl = String(input);
    if (!requestUrl.includes("_=")) {
      const stale = [...serverHighlights];
      return new Promise<Response>(resolve => {
        pendingResponses.push({ resolve: () => resolve(Response.json(articleSnapshot(stale))), signal: init?.signal });
      });
    }
    activeRefetches.push({ url: requestUrl, cache: init?.cache });
    return Response.json(articleSnapshot([...serverHighlights]));
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } } });
  const activeQuery = articleQuery(targetCode, false, "all", 1);
  const inactiveQuery = articleQuery(targetCode, false, "reading", 1);

  queryClient.setQueryData(activeQuery.queryKey, articleSnapshot([]));
  queryClient.setQueryData(inactiveQuery.queryKey, articleSnapshot([]));
  const observer = new QueryObserver(queryClient, { ...activeQuery, refetchOnMount: false });
  const unsubscribe = observer.subscribe(() => {});
  t.after(() => unsubscribe());

  const addPrefetch = queryClient.prefetchQuery(inactiveQuery);
  assert.equal(pendingResponses.length, 1);

  serverHighlights = [mark];
  await applyArticleResult(queryClient, targetCode, { type: "highlight", data: {} }, { highlights: [mark] });
  assert.equal(pendingResponses[0]?.signal?.aborted, true);
  pendingResponses[0]?.resolve();
  await addPrefetch;
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(activeRefetches.length, 1);
  assert.match(activeRefetches[0]!.url, new RegExp(`^/api/r/${targetCode}\\?_=\\d+$`));
  assert.equal(activeRefetches[0]!.cache, "no-store");
  assert.deepEqual(queryClient.getQueryData<ReaderArticle>(activeQuery.queryKey)?.actions?.highlights, [mark]);
  assert.deepEqual(queryClient.getQueryData<ReaderArticle>(inactiveQuery.queryKey)?.actions?.highlights, [mark]);

  const inactivePage2 = articleQuery(targetCode, false, "reading", 2);
  queryClient.setQueryData(inactivePage2.queryKey, articleSnapshot([mark]));
  const deletePrefetch = queryClient.fetchQuery({
    queryKey: inactivePage2.queryKey,
    queryFn: ({ signal }) =>
      new Promise<ReaderArticle>(resolve => {
        pendingResponses.push({ resolve: () => resolve(articleSnapshot([mark])), signal });
      }),
  });
  assert.equal(pendingResponses.length, 2);

  serverHighlights = [];
  await applyArticleResult(queryClient, targetCode, { type: "delete", data: { id: mark.id } }, {});
  assert.equal(pendingResponses[1]?.signal?.aborted, true);
  pendingResponses[1]?.resolve();
  await deletePrefetch.catch(() => {});
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(activeRefetches.length, 2);
  assert.deepEqual(queryClient.getQueryData<ReaderArticle>(activeQuery.queryKey)?.actions?.highlights, []);
  assert.deepEqual(queryClient.getQueryData<ReaderArticle>(inactiveQuery.queryKey)?.actions?.highlights, []);
  assert.deepEqual(queryClient.getQueryData<ReaderArticle>(inactivePage2.queryKey)?.actions?.highlights, []);
});

test("reconcileArticleOnError marks article for revalidation on ambiguous errors and skips 4xx rejections", async t => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ input: string; cache?: RequestCache }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input: String(input), cache: init?.cache });
    return Response.json({ ok: true });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rejectedCode = shareCode(81);
  reconcileArticleOnError(queryClient, rejectedCode, { type: "highlight", data: {} }, new ReaderError("请输入 6 位密码。", 401, true));
  const rejectedQuery = articleQuery(rejectedCode, false, "all", 1);
  await rejectedQuery.queryFn!({ client: undefined as never, queryKey: rejectedQuery.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.equal(calls[0]?.input, `/api/r/${rejectedCode}`);
  assert.equal(calls[0]?.cache, undefined);

  const networkCode = shareCode(82);
  reconcileArticleOnError(queryClient, networkCode, { type: "delete", data: {} }, new ReaderError("操作失败，请稍后重试。", 0));
  const networkQuery = articleQuery(networkCode, false, "all", 1);
  await networkQuery.queryFn!({ client: undefined as never, queryKey: networkQuery.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.match(calls[1]?.input ?? "", new RegExp(`^/api/r/${networkCode}\\?_=\\d+$`));
  assert.equal(calls[1]?.cache, "no-store");
});

test("highlight list returns code and field for located, unlocated, and unavailable-article items, and deleting an unavailable article highlight succeeds", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const activePage = structuredClone(page);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) {
      const body = JSON.parse(String(init?.body || "{}")) as { filter?: { or?: Array<{ unique_id?: { equals?: number } }>; unique_id?: { equals?: number } } };
      const requestedIds = body.filter?.or ? body.filter.or.map(item => item.unique_id?.equals) : [body.filter?.unique_id?.equals];
      return Response.json({ results: requestedIds.includes(42) ? [activePage] : [] });
    }
    throw new Error(`unexpected fetch ${input}`);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db };
  const { csrf, cookie } = await highlightSession(env);
  const saved = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, field: "translation", start: "5", end: "7", quote: "重复" }) }), env);
  assert.equal(saved.status, 200);
  const locatedId = ((await saved.json()) as { highlight: { id: string } }).highlight.id;

  const unlocatedId = "33333333-3333-4333-8333-333333333333";
  const unavailableId = "44444444-4444-4444-8444-444444444444";
  const unavailableNumber = 99;
  const unavailableCode = shareCode(unavailableNumber);
  const insert = sql.prepare('INSERT INTO highlights (id,excerpt_number,excerpt_page_id,field,start,"end",quote,prefix,suffix,body_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insert.run(unlocatedId, 42, pageId, "original", 0, 4, "Gone", "", "", "stale-hash", "2026-01-02T00:00:00.000Z");
  insert.run(unavailableId, unavailableNumber, "99999999-9999-4999-8999-999999999999", "translation", 0, 2, "缺失", "", "", "missing-hash", "2026-01-03T00:00:00.000Z");

  const listResponse = await worker.fetch(new Request(`${origin}/api/read?tab=highlights`), env);
  assert.equal(listResponse.status, 200);
  const list = await listResponse.json<ReaderList>();
  assert.equal(list.kind, "highlights");
  if (list.kind !== "highlights") return;

  const locatedItem = list.items.find(item => item.id === locatedId);
  assert.equal(locatedItem?.code, code);
  assert.equal(locatedItem?.field, "translation");
  assert.equal(locatedItem?.located, true);
  assert.equal(locatedItem?.article?.code, code);

  const unlocatedItem = list.items.find(item => item.id === unlocatedId);
  assert.equal(unlocatedItem?.code, code);
  assert.equal(unlocatedItem?.field, "original");
  assert.equal(unlocatedItem?.located, false);
  assert.equal(unlocatedItem?.article?.code, code);

  const unavailableItem = list.items.find(item => item.id === unavailableId);
  assert.equal(unavailableItem?.code, unavailableCode);
  assert.equal(unavailableItem?.field, "translation");
  assert.equal(unavailableItem?.located, false);
  assert.equal(unavailableItem?.article, null);

  const missingEndpoint = `${origin}/read/highlight/${unavailableCode}`;
  const opened = await worker.fetch(new Request(missingEndpoint, { headers: { Accept: "application/json", Cookie: cookie } }), env);
  assert.equal(opened.status, 200);
  const missingCsrf = ((await opened.json()) as { csrf: string }).csrf;
  const missingCsrfCookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const sessionOnly = cookie.split("; ")[1]!;
  const deleted = await worker.fetch(
    new Request(missingEndpoint, {
      method: "POST",
      headers: { Origin: origin, Cookie: `${missingCsrfCookie}; ${sessionOnly}`, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf: missingCsrf, action: "delete", id: unavailableId }),
    }),
    env,
  );
  assert.equal(deleted.status, 200);
  const deletedBody = (await deleted.json()) as { id: string; deleted: boolean };
  assert.equal(deletedBody.id, unavailableId);
  assert.equal(deletedBody.deleted, true);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights WHERE id=?").get(unavailableId) as { n: number }).n, 0);
});

test("relocating a highlight updates it in-place, validates errors, and updates unlocatedHighlights", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const activePage = structuredClone(page);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ results: [activePage] })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db };
  const opened = await worker.fetch(new Request(url, { headers: { Accept: "application/json" } }), env);
  const csrfCookie = opened.headers.get("set-cookie")!.split(";")[0]!;
  const { csrf } = (await opened.json()) as { csrf: string };
  const verified = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: csrfCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, action: "verify", pin: "012345" }) }), env);
  const sessionCookie = verified.headers.get("set-cookie")!.split(";")[0]!;
  const authedCookie = `${csrfCookie}; ${sessionCookie}`;

  function post(body: Record<string, string>, requestOrigin = origin, cookieHeader = authedCookie) {
    return worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: requestOrigin, Cookie: cookieHeader, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrf, action: "relocate", ...body }),
      }),
      env,
    );
  }

  const createdAt = "2025-11-11T11:11:11.000Z";
  const orphanId = "55555555-5555-4555-8555-555555555555";
  const otherArticleId = "66666666-6666-4666-8666-666666666666";
  const insert = sql.prepare('INSERT INTO highlights (id,excerpt_number,excerpt_page_id,field,start,"end",quote,prefix,suffix,body_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insert.run(orphanId, 42, "old-page-id", "translation", 0, 2, "旧句", "", "", "stale-hash", createdAt);
  insert.run(otherArticleId, 43, pageId, "translation", 0, 1, "甲", "", "", "stale-hash", createdAt);

  const existingSaved = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: authedCookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, field: "translation", start: "0", end: "1", quote: "甲" }) }), env);
  assert.equal(existingSaved.status, 200);

  const beforeDetail = await (await worker.fetch(new Request(`${origin}/api/r/${code}`), env)).json<ReaderArticle>();
  assert.deepEqual(beforeDetail.actions?.unlocatedHighlights, [{ id: orphanId, field: "translation", quote: "旧句" }]);

  assert.equal((await post({ id: orphanId, field: "translation", start: "5", end: "7", quote: "重复" }, "https://evil.example", csrfCookie)).status, 403);
  assert.equal((await post({ csrf: "0".repeat(64), id: orphanId, field: "translation", start: "5", end: "7", quote: "重复" }, origin, csrfCookie)).status, 403);
  assert.equal((await post({ id: orphanId, field: "translation", start: "5", end: "7", quote: "重复" }, origin, csrfCookie)).status, 401);
  assert.equal((await post({ id: "bad-id", field: "translation", start: "5", end: "7", quote: "重复" })).status, 400);
  assert.equal((await post({ id: orphanId, field: "translation", ranges: JSON.stringify(disjointRanges) })).status, 400);
  assert.equal((await post({ id: orphanId, field: "translation", start: "5", end: "7", quote: "伪造" })).status, 409);
  assert.equal((await post({ id: orphanId, field: "translation", start: "0", end: "1", quote: "甲" })).status, 409);
  assert.equal((await post({ id: "77777777-7777-4777-8777-777777777777", field: "translation", start: "5", end: "7", quote: "重复" })).status, 404);
  assert.equal((await post({ id: otherArticleId, field: "translation", start: "5", end: "7", quote: "重复" })).status, 404);

  const relocated = await post({ id: orphanId, field: "original", ranges: JSON.stringify([{ start: 0, end: 8, quote: "Original" }]) });
  assert.equal(relocated.status, 200);
  const relocatedBody = (await relocated.json()) as { highlight: ResolvedHighlight; highlights: ResolvedHighlight[] };
  assert.deepEqual(relocatedBody.highlight, { id: orphanId, field: "original", start: 0, end: 8 });
  assert.deepEqual(relocatedBody.highlights, [{ id: orphanId, field: "original", start: 0, end: 8 }]);

  const row = sql.prepare('SELECT id, excerpt_page_id, field, start, "end", quote, prefix, suffix, body_hash, created_at FROM highlights WHERE id=?').get(orphanId) as {
    id: string;
    excerpt_page_id: string;
    field: string;
    start: number;
    end: number;
    quote: string;
    prefix: string;
    suffix: string;
    body_hash: string;
    created_at: string;
  };
  assert.equal(row.id, orphanId);
  assert.equal(row.excerpt_page_id, pageId);
  assert.equal(row.field, "original");
  assert.equal(row.start, 0);
  assert.equal(row.end, 8);
  assert.equal(row.quote, "Original");
  assert.equal(row.prefix, "");
  assert.equal(row.suffix, "text");
  assert.notEqual(row.body_hash, "stale-hash");
  assert.equal(row.created_at, createdAt);

  const retrySame = await post({ id: orphanId, field: "original", start: "0", end: "8", quote: "Original" });
  assert.equal(retrySame.status, 200);
  const retryBody = (await retrySame.json()) as { highlight: ResolvedHighlight; highlights: ResolvedHighlight[] };
  assert.deepEqual(retryBody.highlight, { id: orphanId, field: "original", start: 0, end: 8 });
  assert.deepEqual(retryBody.highlights, [{ id: orphanId, field: "original", start: 0, end: 8 }]);

  const afterDetail = await (await worker.fetch(new Request(`${origin}/api/r/${code}`), env)).json<ReaderArticle>();
  assert.deepEqual(afterDetail.actions?.unlocatedHighlights, []);
  assert.ok(afterDetail.actions?.highlights.some(mark => mark.id === orphanId && mark.field === "original" && mark.start === 0 && mark.end === 8));

  const unlocatedToDelete = "88888888-8888-4888-8888-888888888888";
  insert.run(unlocatedToDelete, 42, pageId, "translation", 0, 2, "待删", "", "", "stale-hash", createdAt);
  const withSecondOrphan = await (await worker.fetch(new Request(`${origin}/api/r/${code}`), env)).json<ReaderArticle>();
  assert.deepEqual(withSecondOrphan.actions?.unlocatedHighlights, [{ id: unlocatedToDelete, field: "translation", quote: "待删" }]);
  const deletedOrphan = await post({ action: "delete", id: unlocatedToDelete });
  assert.equal(deletedOrphan.status, 200);
  const afterDelete = await (await worker.fetch(new Request(`${origin}/api/r/${code}`), env)).json<ReaderArticle>();
  assert.deepEqual(afterDelete.actions?.unlocatedHighlights, []);
});

test("validateArticleSearch, removeHighlightFromListCaches, and relocate error reconciliation behave as expected", async t => {
  const upperId = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE";
  assert.deepEqual(validateArticleSearch({ tab: "highlights", page: "2", relocate: upperId }), {
    page: 2,
    relocate: upperId.toLowerCase(),
  });
  assert.deepEqual(validateArticleSearch({ tab: "all", relocate: "not-a-uuid" }), {
    page: undefined,
  });

  const originalFetch = globalThis.fetch;
  const calls: Array<{ input: string; cache?: RequestCache }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input: String(input), cache: init?.cache });
    return Response.json({ ok: true });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } } });
  const targetCode = shareCode(83);
  const keepId = "11111111-1111-4111-8111-111111111111";
  const dropId = "22222222-2222-4222-8222-222222222222";
  const pageData: ReaderList = {
    kind: "highlights",
    hasMore: false,
    available: true,
    items: [
      { id: keepId, code: targetCode, field: "translation", quote: "保留", located: true, article: null },
      { id: dropId, code: targetCode, field: "translation", quote: "删除", located: false, article: null },
    ],
  };
  queryClient.setQueryData([...listKey("highlights"), 1], pageData);
  queryClient.setQueryData(["reader", "infinite", "highlights", 1], { pages: [pageData], pageParams: [1] });
  const articleKeyQuery = articleQuery(targetCode, false, "highlights", 1);
  queryClient.setQueryData<ReaderArticle>(articleKeyQuery.queryKey, {
    item: { code: targetCode, title: "测试", titleLang: "zh-CN", source: "", author: "" },
    lang: "zh-CN",
    originalLang: "en",
    originalTitle: "",
    originalUrl: null,
    publisher: "",
    chapter: "",
    date: "",
    body: [],
    field: "translation",
    original: [],
    terms: [],
    actions: {
      favorite: false,
      notionUrl: "https://notion.so/test",
      highlightsEnabled: true,
      highlights: [{ id: keepId, field: "translation", start: 0, end: 2 }],
      unlocatedHighlights: [{ id: dropId, field: "translation", quote: "删除" }],
    },
  });

  await removeHighlightFromListCaches(queryClient, dropId, targetCode);

  const updatedPage = queryClient.getQueryData<ReaderList>([...listKey("highlights"), 1]);
  assert.equal(updatedPage?.kind, "highlights");
  if (updatedPage?.kind === "highlights") {
    assert.deepEqual(
      updatedPage.items.map(item => item.id),
      [keepId],
    );
  }
  const updatedInfinite = queryClient.getQueryData<{ pages: ReaderList[]; pageParams: number[] }>(["reader", "infinite", "highlights", 1]);
  assert.equal(updatedInfinite?.pages[0]?.kind, "highlights");
  if (updatedInfinite?.pages[0]?.kind === "highlights") {
    assert.deepEqual(
      updatedInfinite.pages[0].items.map(item => item.id),
      [keepId],
    );
  }
  const updatedArticle = queryClient.getQueryData<ReaderArticle>(articleKeyQuery.queryKey);
  assert.deepEqual(updatedArticle?.actions?.unlocatedHighlights, []);
  assert.equal(updatedArticle?.actions?.highlights.length, 1);

  const relocateCode = shareCode(84);
  reconcileArticleOnError(queryClient, relocateCode, { type: "relocate", data: {} }, new ReaderError("更新划线失败，请稍后再试。", 502));
  const relocateQuery = articleQuery(relocateCode, false, "all", 1);
  await relocateQuery.queryFn!({ client: undefined as never, queryKey: relocateQuery.queryKey, signal: new AbortController().signal, meta: undefined });
  assert.match(calls.at(-1)?.input ?? "", new RegExp(`^/api/r/${relocateCode}\\?_=\\d+$`));
  assert.equal(calls.at(-1)?.cache, "no-store");
});

test("OpenAI explanations validate signed selections, ignore direct=1 and save only once across fallback", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  // INSERT OR IGNORE can hide a second save when counting the final rows.
  sql.exec("CREATE TEMP TABLE attempts (id TEXT); CREATE TEMP TRIGGER record_attempt BEFORE INSERT ON highlights BEGIN INSERT INTO attempts VALUES (NEW.id); END;");
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "proxy-key", OPENAI_API_KEY: " official-key " };
  const { csrf, cookie } = await highlightSession(env);
  const upstream: Array<{ url: string; auth: string | null }> = [];
  let blocked = false;
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    assert.equal(init?.redirect, "manual");
    assert.match(JSON.parse(String(init?.body)).input, /解释一下：重复$/);
    upstream.push({ url: String(input), auth: new Headers(init?.headers).get("Authorization") });
    if (blocked && input === "https://api.openai.com/v1/responses") return Response.json({ error: { code: "unsupported_country_region_territory", message: "official-key" } }, { status: 403 });
    return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "解释" }] }] });
  });
  const post = (data: Record<string, string> = {}, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", ...headers },
        body: new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复", ...data }),
      }),
      env,
    );
  const get = await worker.fetch(new Request(url, { headers: { Cookie: cookie, Accept: "application/json" } }), env);
  assert.doesNotMatch(await get.text(), /official-key|proxy-key/);
  const sessionless = cookie.split("; ")[0]!;
  for (const [rejected, status] of [
    [await post({}, { Origin: "https://evil.example" }), 403],
    [await post({ csrf: "0".repeat(64) }), 403],
    [await post({}, { Cookie: sessionless }), 401],
    [await post({ pin: "999999" }, { Cookie: sessionless }), 401],
    [await post({ direct: "1", quote: "不符" }), 409],
    [await post({ save: "1", quote: "不符" }), 409],
  ] as const) {
    assert.equal(rejected.status, status);
    assert.doesNotMatch(await rejected.text(), /official-key|proxy-key/);
  }
  assert.equal(upstream.length, 0);
  const openai = { url: "https://api.openai.com/v1/responses", auth: "Bearer official-key" };
  const result = { ok: true, favorite: true, explanation: "解释", markdown: [{ type: "element", tag: "p", children: [{ type: "text", text: "解释" }] }] };
  const response = await post({ provider: "ai302", direct: "1", origin: "https://outside.example" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), result);
  assert.deepEqual(await (await post({ pin: sessionEnv.FAVORITE_PIN }, { Cookie: sessionless })).json(), result);
  assert.deepEqual(await (await post({ direct: "1" }, { Accept: "text/html" })).json(), result);
  assert.deepEqual(upstream, [openai, openai, openai]);
  upstream.length = 0;

  blocked = true;
  const saved = await post({ save: "1", provider: "ai302", fallback: "0", direct: "1" });
  assert.equal(saved.status, 200);
  const rows = sql.prepare("SELECT id FROM highlights").all();
  assert.equal(rows.length, 1);
  assert.deepEqual(sql.prepare("SELECT id FROM attempts").all(), rows);
  assert.deepEqual(await saved.json(), { ...result, highlights: [{ id: rows[0]!.id, field: "translation", start: 5, end: 7 }] });
  assert.deepEqual(upstream, [openai, { url: "https://api.302ai.cn/v1/responses", auth: "Bearer proxy-key" }]);
});

test("302.AI handles missing OpenAI keys and ignores legacy routing settings without following redirects", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "proxy-key", OPENAI_API_KEY: " " };
  const { csrf, cookie } = await highlightSession(env);
  const upstream: string[] = [];
  let redirect = false;
  let unavailable = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    upstream.push(String(input));
    assert.equal(init?.redirect, "manual");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("User-Agent"), "Reader/1.0");
    assert.equal(headers.get("Authorization"), "Bearer proxy-key");
    assert.equal(headers.get("Accept"), "application/json");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "gpt-6-luna");
    assert.equal(body.store, false);
    assert.match(body.input, /解释一下：重复$/);
    if (redirect) return new Response(null, { status: 307, headers: { Location: "https://outside.example/" } });
    if (unavailable) throw new TypeError("proxy-key and private upstream message");
    return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "解释" }] }] });
  });
  t.mock.method(console, "error", () => {});
  const post = (values: string = "", bindings = env) => {
    const body = new URLSearchParams({ csrf, action: "explain", field: "translation", start: "5", end: "7", quote: "重复" });
    for (const [key, value] of new URLSearchParams(values)) body.append(key, value);
    return worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json" }, body }), bindings);
  };
  const inputs = ["", "provider=openai&direct=1&fallback=0", "provider=https://outside.example&provider=ai302&fallback=0&fallback=1&origin=https://outside.example"];
  for (const input of inputs) {
    const response = await post(input);
    assert.equal(response.status, 200);
    const result = (await response.json()) as { explanation?: string; direct?: unknown };
    assert.equal(result.explanation, "解释");
    assert.equal(result.direct, undefined);
    assert.ok(!JSON.stringify(result).includes("-key"));
  }
  assert.deepEqual(
    upstream,
    inputs.map(() => "https://api.302ai.cn/v1/responses"),
  );

  for (const bindings of [
    { ...env, OPENAI_API_KEY: " proxy-key " },
    { ...env, AI302_API_KEY: "" },
  ]) {
    const response = await post("", bindings);
    assert.equal(response.status, 503);
    assert.ok(!(await response.text()).includes("-key"));
  }
  assert.equal(upstream.length, inputs.length);

  redirect = true;
  const redirected = await post();
  assert.equal(redirected.status, 502);
  assert.ok(!(await redirected.text()).includes("outside.example"));
  assert.equal(upstream.length, 4);
  redirect = false;
  unavailable = true;
  const networkError = await post();
  assert.equal(networkError.status, 502);
  assert.deepEqual(await networkError.json(), { error: "无法连接 302.AI，请稍后重试。" });
  assert.equal(upstream.length, 5);
  assert.equal(upstream[4], "https://api.302ai.cn/v1/responses");
});

test("study streams only the fallback answer after a regional block and ignores save=1", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "private-key", OPENAI_API_KEY: "official-key" };
  const { csrf, cookie } = await highlightSession(env);
  const header = '["en","这是正文选区。",["原始的。"]]\n';
  const entry = '[1,"Original","/əˈrɪdʒənəl/","形容词","最初的。","The original text.","原文。","该词修饰什么？","它修饰 text。","original",0,null]';
  const frame = (type: string, fields: object) => `data: ${JSON.stringify({ type, ...fields })}\n\n`;
  const upstream: Array<{ url: string; auth: string | null }> = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(AbortSignal, "timeout", (milliseconds: number) => {
    assert.equal(milliseconds, 150_000);
    return new AbortController().signal;
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "gpt-5.4");
    assert.equal(body.stream, true);
    assert.match(body.input, /"选文":\["Original"\]/);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("User-Agent"), "Reader/1.0");
    assert.equal(headers.get("Accept"), "text/event-stream");
    upstream.push({ url: String(input), auth: headers.get("Authorization") });
    if (input === "https://api.openai.com/v1/responses") return Response.json({ error: { code: "unsupported_country_region_territory", message: "official-key" } }, { status: 403 });
    return new Response(frame("response.output_text.delta", { delta: header }) + frame("response.output_text.delta", { delta: entry }) + frame("response.completed", { response: { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: header + entry }] }] } }), {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const post = (changes: Record<string, string> = {}, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", ...headers },
        body: new URLSearchParams({ csrf, action: "study", field: "original", start: "0", end: "8", quote: "Original", save: "1", stream: "1", ...changes }),
      }),
      env,
    );

  assert.equal((await post({}, { Origin: "https://wrong.example" })).status, 403);
  assert.equal((await post({ csrf: "0".repeat(64) })).status, 403);
  assert.equal((await post({}, { Cookie: cookie.split("; ")[0]! })).status, 401);
  assert.equal((await post({ quote: "Unedited" })).status, 409);
  assert.equal((await post({ provider: "openai", direct: "1", quote: "Unedited" })).status, 409);
  assert.equal(upstream.length, 0);
  const response = await post();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/x-ndjson/);
  assert.deepEqual(
    (await response.text())
      .trim()
      .split("\n")
      .map(line => JSON.parse(line)),
    [
      { type: "delta", delta: header },
      { type: "delta", delta: entry },
      { type: "result", result: { ok: true, favorite: true, explanation: header + entry } },
    ],
  );
  assert.deepEqual(upstream, [
    { url: "https://api.openai.com/v1/responses", auth: "Bearer official-key" },
    { url: "https://api.302ai.cn/v1/responses", auth: "Bearer private-key" },
  ]);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 0);
});

test("study detail in HKG sends only the focused sentence and word to both providers during fallback", async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "proxy-key", OPENAI_API_KEY: "official-key" };
  const { csrf, cookie } = await highlightSession(env);
  const excerpt = structuredClone(page);
  excerpt.properties.正文.rich_text[0]!.plain_text = "First sentence. Skip. Second sentence.";
  const ranges = [
    { start: 0, end: 14, quote: "First sentence." },
    { start: 19, end: 34, quote: "Second sentence." },
  ];
  const detail = '["My second try was better.","我第二次做得更好。","Second 指哪个顺序？","它指第一个之后的位置。"]';
  const upstream: Array<{ url: string; auth: string | null }> = [];
  t.mock.method(console, "error", () => {});
  let malformed = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [excerpt] });
    assert.equal(init?.redirect, "manual");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Accept"), "application/json");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "gpt-5.4");
    assert.equal(body.store, false);
    assert.equal(body.stream, undefined);
    assert.deepEqual(JSON.parse(body.input.split("\n").at(-1).slice("数据：".length)), { 原句: "Second sentence.", 目标: "Second" });
    assert.doesNotMatch(body.input, /First sentence|Skip\.|测试/);
    upstream.push({ url: String(input), auth: headers.get("Authorization") });
    if (!malformed && input === "https://api.302ai.cn/v1/responses") return Response.json({ error: { err_code: -10014, message: "proxy-key" } }, { status: 403 });
    return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: malformed ? '["one field"]' : detail }] }] });
  });
  const post = (changes: Record<string, string> = {}, append?: [string, string]) => {
    const body = new URLSearchParams({ csrf, action: "study", field: "original", ranges: JSON.stringify(ranges), focus: "Second", sentence: "1", save: "1", stream: "1", context: "paragraph", ...changes });
    if (append) body.append(...append);
    const request = new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie, Accept: "application/json" }, body });
    Object.defineProperty(request, "cf", { value: { colo: "HKG" } });
    return worker.fetch(request, env);
  };

  const invalidTargets: Record<string, string>[] = [{ focus: "First" }, { focus: "" }, { sentence: "" }, { sentence: "2" }];
  for (const changes of invalidTargets) assert.equal((await post(changes)).status, 400);
  assert.equal((await post({}, ["focus", "First"])).status, 400);
  assert.equal((await post({}, ["sentence", "0"])).status, 400);
  assert.equal((await post({ ranges: JSON.stringify([ranges[0], { start: 19, end: 34, quote: "Second fragment." }]) })).status, 409);
  assert.equal((await post({ provider: "openai", direct: "1", focus: "First" })).status, 400);
  assert.equal(upstream.length, 0);

  const response = await post({ provider: "openai", fallback: "0", direct: "1" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, favorite: true, explanation: detail });
  assert.deepEqual(upstream, [
    { url: "https://api.302ai.cn/v1/responses", auth: "Bearer proxy-key" },
    { url: "https://api.openai.com/v1/responses", auth: "Bearer official-key" },
  ]);
  malformed = true;
  const invalidResponse = await post();
  assert.equal(invalidResponse.status, 502);
  assert.deepEqual(await invalidResponse.json(), { error: "未能生成完整单词详解，请稍后再试。" });
  assert.equal(upstream.length, 3);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 0);
});

test("proxy explanation delivers text before completion and returns saved highlights", { timeout: 3000 }, async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "private-key" };
  const { csrf, cookie } = await highlightSession(env);
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  let streamed: Response | undefined;
  let calls = 0;
  const send = (type: string, fields: object) => upstream.enqueue(encoder.encode(`data: ${JSON.stringify({ type, ...fields })}\n\n`));
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === `/read/highlight/${code}`) {
      const headers = new Headers(init?.headers);
      headers.set("Origin", origin);
      headers.set("Cookie", cookie);
      const response = await worker.fetch(new Request(url, { ...init, headers }), env);
      if (init?.method === "POST") {
        assert.equal((init.body as URLSearchParams).get("csrf"), csrf);
        assert.equal((init.body as URLSearchParams).get("stream"), "1");
        streamed = response;
      }
      return response;
    }
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    assert.equal(input, "https://api.302ai.cn/v1/responses");
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    if (++calls === 2) return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "最终说明" }] }] });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        upstream = controller;
        send("response.reasoning_text.delta", { delta: "private reasoning" });
        send("response.output_text.delta", { delta: "说明" });
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  });
  const chunks: string[] = [];
  let report!: () => void;
  const first = new Promise<void>(resolve => {
    report = resolve;
  });
  const action = { type: "explain", data: { action: "explain", field: "translation", start: "5", end: "7", quote: "重复", save: "1" } } as const;
  const pending = submitReaderAction(code, action, {
    onText: text => {
      chunks.push(text);
      report();
    },
  });
  await first;
  assert.deepEqual(chunks, ["说明"]);
  assert.match(streamed?.headers.get("content-type") || "", /^application\/x-ndjson/);
  assert.match(streamed?.headers.get("set-cookie") || "", /__Host-read-session=/);
  assert.equal(streamed?.headers.get("cache-control"), "no-store");
  send("response.output_text.delta", { delta: "完毕" });
  send("response.completed", { response: { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "说明完毕" }] }] } });
  const result = await pending;
  assert.deepEqual(chunks, ["说明", "说明完毕"]);
  assert.equal(result.explanation, "说明完毕");
  assert.ok(result.markdown?.length);
  assert.equal(result.highlights?.length, 1);
  assert.equal((sql.prepare("SELECT id FROM highlights").get() as { id: string }).id, result.highlights?.[0]?.id);
  assert.ok(!JSON.stringify(result).includes("private"));
  const fallback: string[] = [];
  const fallbackResult = await submitReaderAction(code, { ...action, data: { ...action.data, save: "0" } }, { onText: text => fallback.push(text) });
  assert.deepEqual(fallback, ["最终说明"]);
  assert.equal(fallbackResult.explanation, "最终说明");
  assert.equal(calls, 2);
  assert.equal((sql.prepare("SELECT count(*) AS n FROM highlights").get() as { n: number }).n, 1);
});

test("proxy explanation authorizes streaming and safely handles upstream failure, timeout and downstream cancellation", { timeout: 3000 }, async t => {
  const { db, sql } = database();
  t.after(() => sql.close());
  const env = { ...sessionEnv, HIGHLIGHTS_DB: db, AI302_API_KEY: "private-key", OPENAI_API_KEY: "official-key" };
  const { csrf, cookie } = await highlightSession(env);
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  let upstreamSignal: AbortSignal | null | undefined;
  let cancelled = 0;
  let timer!: AbortController;
  let calls = 0;
  const send = (payload: string) => upstream.enqueue(encoder.encode(`data: ${payload}\n\n`));
  t.mock.method(AbortSignal, "timeout", (milliseconds: number) => {
    assert.equal(milliseconds, 60000);
    timer = new AbortController();
    return timer.signal;
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/data_sources/source/query")) return Response.json({ results: [page] });
    calls++;
    assert.equal(input, "https://api.openai.com/v1/responses");
    upstreamSignal = init?.signal;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        upstream = controller;
        send('{"type":"response.output_text.delta","delta":"说明"}');
      },
      cancel() {
        cancelled++;
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  });
  const post = (changes: Record<string, string> = {}, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(url, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", ...headers },
        body: new URLSearchParams({ csrf, stream: "1", action: "explain", field: "translation", start: "5", end: "7", quote: "重复", ...changes }),
      }),
      env,
    );
  assert.equal((await post({}, { Origin: "https://wrong.example" })).status, 403);
  assert.equal((await post({ csrf: "0".repeat(64) })).status, 403);
  assert.equal((await post({}, { Cookie: cookie.split("; ")[0]! })).status, 401);
  assert.equal(calls, 0);
  const decoder = new TextDecoder();
  for (const failure of ["malformed", "incomplete", "regional", "timeout", "cancel"] as const) {
    const response = await post();
    const body = response.body!.getReader();
    const first = await body.read();
    assert.deepEqual(JSON.parse(decoder.decode(first.value)), { type: "delta", delta: "说明" });
    if (failure === "cancel") {
      await body.cancel();
      assert.equal(upstreamSignal?.aborted, true);
      continue;
    }
    if (failure === "timeout") timer.abort();
    else if (failure === "incomplete") send('{"type":"response.incomplete","error":{"message":"private-key"}}');
    else if (failure === "regional") send('{"type":"response.failed","response":{"error":{"code":"unsupported_country_region_territory","message":"private-key"}}}');
    else send("malformed private-key");
    const next = await body.read();
    const error = failure === "timeout" ? "解释超时，请重试。" : failure === "regional" ? "AI 服务不支持当前地区。" : "未能生成完整解释，请稍后再试。";
    assert.deepEqual(JSON.parse(decoder.decode(next.value)), { type: "error", error, status: failure === "timeout" ? 504 : 502 });
    assert.equal((await body.read()).done, true);
  }
  assert.equal(cancelled, 5);
  assert.equal(calls, 5, "a partial answer or cancellation must never start another provider");
});
