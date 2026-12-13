import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { chromium, type Locator } from "playwright-core";
import type { ReaderArticle } from "../src/reader/data.ts";

const quote = "船靠岸的时候，狗先站了起来。它认得发动机的声音。".repeat(36);
const mark = { id: "12345678-1234-1234-1234-123456789abc", field: "translation", quote: "旧摘录" } as const;
const article: ReaderArticle = {
  item: { code: "abc123", title: "归途", titleLang: "zh", source: "", author: "" },
  lang: "zh",
  field: "translation",
  body: [{ parts: [{ text: quote }], quote, start: 0, end: quote.length }],
  original: [],
  originalLang: "",
  originalTitle: "",
  originalUrl: null,
  terms: [],
  publisher: "",
  chapter: "",
  date: "",
  actions: { favorite: false, notionUrl: "", highlightsEnabled: true, highlights: [], unlocatedHighlights: [mark] },
};

async function edges(element: Locator) {
  await element.waitFor();
  return element.evaluate(node => {
    const { left, right } = node.getBoundingClientRect();
    return [left, right];
  });
}

test("article, progress, Zen and explanation keep the same reading column", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== "https://reader.test") return route.abort();
    if (pathname === "/r/abc123" || pathname === "/reader") return route.fulfill({ path: "dist/client/_shell.html" });
    if (pathname.startsWith("/assets/")) return route.fulfill({ path: join("dist/client", pathname) });
    if (pathname === "/api/r/abc123") return route.fulfill({ json: article });
    if (pathname === "/api/read") return route.fulfill({ json: { kind: "articles", items: [article.item], hasMore: false } });
    if (pathname === "/api/session") return route.fulfill({ json: { authenticated: true } });
    if (pathname === "/api/progress/abc123") return route.fulfill({ json: { progress: 0.6 } });
    if (pathname === "/read/highlight/abc123") {
      return route.fulfill({ json: request.method() === "GET" ? { authenticated: true, csrf: "test" } : { explanation: "它先听见了船的声音。" } });
    }
    return route.abort();
  });

  for (const [width, height, column] of [
    [540, 664, 365],
    [393, 844, 341],
    [320, 568, 268],
    [439, 680, 365],
    [440, 681, 365],
    [719, 800, 365],
    [720, 800, 576],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("https://reader.test/reader");
    const list = await edges(page.locator(".read-list"));
    const header = await edges(page.locator(".read-bar"));
    const categories = await edges(page.locator(".categories"));
    await page.goto(`https://reader.test/r/abc123?relocate=${mark.id}`);
    const relocation = await edges(page.locator(".relocate-bar-row"));
    await page.goto("https://reader.test/r/abc123");
    const paragraph = page.locator("#body-body[data-hold] [data-paragraph]");
    const body = await edges(paragraph);
    const progress = await edges(page.locator(".progress"));
    const sync = page.getByRole("region", { name: "阅读进度同步" });
    const syncEdges = await edges(sync);
    const syncBottom = await sync.evaluate(node => node.getBoundingClientRect().bottom);
    const contentTop = await page.getByRole("main").evaluate(node => node.getBoundingClientRect().top);
    await paragraph.press("Enter");
    const zen = await edges(page.locator("#body-preview"));
    await page.getByRole("button", { name: "解释", exact: true }).click();
    const excerpt = await edges(page.locator("#explanation-quote"));
    const answer = await edges(page.locator("#explanation-text p"));
    const expected = [(width - column) / 2, (width + column) / 2];
    const mismatches = Object.entries({ list, header, categories, relocation, body, progress, sync: syncEdges, zen, excerpt, answer }).filter(([, [left, right]]) => left !== expected[0] || right !== expected[1]);
    assert.deepEqual(mismatches, [], `Expected edges ${expected} at ${width}px. Use .reader-column or its shared width and gutter in src/reader/style.ts.`);
    assert.ok(syncBottom <= contentTop, "Keep the progress prompt above the scrolling article");
    await page.getByRole("button", { name: "展开摘录" }).click();
    assert.deepEqual(await edges(page.locator("#explanation-quote")), body);
    assert.ok(await page.locator("#explanation-quote").evaluate(node => node.scrollHeight <= node.clientHeight + 1));
  }
});
