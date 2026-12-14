import assert from "node:assert/strict";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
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

async function openReader(t: TestContext, article: ReaderArticle, study?: string) {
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
      if (request.method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
      const action = new URLSearchParams(request.postData() || "").get("action");
      return route.fulfill({ json: { explanation: action === "study" ? study : "它先听见了船的声音。" } });
    }
    return route.abort();
  });

  return page;
}

test("article, progress, Zen and explanation keep the same reading column", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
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

test("the account sets one device provider for explanation and study", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "雨だった。";
  const lesson = '["ja","だった 表示过去。",["当时在下雨。"]]\n[1,"雨","あめ","名词","雨","雨が降る。","下雨。","怎么读？","读あめ。","",1,1]';
  const page = await openReader(t, { ...article, lang: "ja", body: [{ quote, parts: [{ text: quote }], start: 0, end: quote.length }] });
  await page.setViewportSize({ width: 320, height: 568 });
  let openaiAvailable = true;
  const submissions: Array<Array<string | null>> = [];
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: true, openaiAvailable } }));
  await page.route("https://reader.test/read/highlight/abc123", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
    const body = new URLSearchParams(request.postData() || "");
    const action = body.get("action");
    submissions.push([action, body.get("provider"), body.get("direct")]);
    if (!openaiAvailable) return route.fulfill({ status: 503, json: { error: "解释暂不可用。" } });
    return route.fulfill({ json: { explanation: action === "study" ? lesson : "当时在下雨。" } });
  });
  const dialog = page.getByRole("dialog", { name: "账户" });
  const account = page.getByRole("button", { name: "账户", exact: true });
  const domestic = dialog.getByRole("radio", { name: "302.AI（国内）" });
  const official = dialog.getByRole("radio", { name: "OpenAI 官方" });
  await page.goto("https://reader.test/reader");
  await account.click();
  await dialog.getByRole("heading", { name: "账户设置" }).waitFor();
  await dialog.getByRole("group", { name: "AI 服务（解释与学习）" }).waitFor();
  assert.ok(await domestic.isChecked());
  assert.ok(await dialog.getByRole("button", { name: "退出登录" }).isVisible());
  await domestic.press("ArrowDown");
  assert.ok(await official.isChecked());
  await dialog.getByRole("button", { name: "完成" }).click();
  await page.reload();
  await account.click();
  assert.ok(await official.isChecked());
  await dialog.getByRole("button", { name: "完成" }).click();

  await page.getByRole("link", { name: "归途", exact: true }).click();
  const paragraph = page.locator("#body-body[data-hold] [data-paragraph]");
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.locator("#explanation-text").getByText("当时在下雨。").waitFor();
  await page.getByRole("button", { name: "关闭解释" }).click();
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await page.getByRole("button", { name: "隐藏假名" }).waitFor();
  assert.deepEqual(submissions, [
    ["explain", "openai", null],
    ["study", "openai", null],
  ]);

  openaiAvailable = false;
  await page.goto("https://reader.test/reader");
  await account.click();
  assert.ok(await official.isDisabled());
  assert.ok(await official.isChecked());
  await dialog.getByText("OpenAI 官方暂不可用。", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "完成" }).click();
  await page.getByRole("link", { name: "归途", exact: true }).click();
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.getByRole("button", { name: "复制摘录" }).waitFor();
  assert.deepEqual(submissions.slice(2), [["explain", "openai", null]]);
});

test("study keeps the Zen selection, shows readings inline, and restores the dictionary after checking the source", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "雨だった。傘を忘れた。";
  const lesson = [
    '["ja","だった 表示过去。",["当时在下雨。","忘了带伞。"]]',
    '[1,"雨","あめ","名词","雨","雨が降る。","下雨。","怎么读？","这里读あめ。","",1,1]',
    '[1,"だった","だった","助动词","当时是。","昨日は雨だった。","昨天下雨。","原形呢？","原形是だ。","だ",0,null,"だ"]',
    '[2,"傘","かさ","名词","伞","傘を買う。","买伞。","怎么读？","读かさ。","",0,1]',
  ].join("\n");
  const page = await openReader(t, { ...article, lang: "ja", body: [{ quote, parts: [{ text: quote }], start: 0, end: quote.length }] }, lesson);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  const paragraph = page.locator("#body-body[data-hold] [data-paragraph]");
  const body = await edges(paragraph);
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "学习", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "学习" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await button("隐藏假名").waitFor();
  assert.deepEqual(await edges(dialog.locator("blockquote")), body);
  assert.deepEqual(await dialog.locator("blockquote rt").allTextContents(), ["あめ", "かさ"]);
  await button("隐藏假名").click();
  assert.equal(await dialog.locator("rt").count(), 0);
  await button("显示假名").click();
  await dialog.locator("blockquote").getByRole("button", { name: "查看 雨 的词条" }).click();
  const word = dialog
    .locator("section")
    .filter({ has: page.getByText("下雨。", { exact: true }) })
    .last();
  await word.getByText("深入了解").click();
  await button("怎么读？").first().click();
  await word.getByText("这里读あめ。").waitFor();
  const top = () => word.evaluate(node => node.getBoundingClientRect().top);
  const position = await top();
  await word.getByText("看原文").click();
  assert.equal(await dialog.locator("blockquote [data-selected] rt").textContent(), "あめ");
  await button("词典").click();
  assert.ok(Math.abs((await top()) - position) < 2);
  await button("下一句").click();
  assert.equal(await button("下一句").isDisabled(), true);
  assert.ok(await dialog.getByRole("heading", { name: "第 2 句" }).evaluate(node => node.getBoundingClientRect().top < 55));
  await dialog
    .locator("section")
    .filter({ has: page.getByText("买伞。", { exact: true }) })
    .last()
    .getByText("看原文")
    .click();
  assert.equal(await dialog.locator("blockquote [data-selected] rt").textContent(), "かさ");
  assert.equal(await button("下一句").isDisabled(), true);
  await button("上一句").click();
  assert.equal(await button("上一句").isDisabled(), true);
  await button("关闭学习").click();
  await page.getByRole("dialog", { name: "专注摘录" }).waitFor();
});
