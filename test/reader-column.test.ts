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

async function openReader(t: TestContext, article: ReaderArticle, study?: string, hasTouch = false, userAgent?: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ hasTouch, userAgent, isMobile: Boolean(userAgent) });
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== "https://reader.test") return route.abort();
    if (pathname === "/r/abc123" || pathname === "/reader" || pathname === "/settings") return route.fulfill({ path: "dist/client/_shell.html" });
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

for (const device of ["iPhone", "Kindle Silk/80.0"]) {
  test(`${device} long press uses the expected selection tools`, { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
    const text = "One small step.";
    const page = await openReader(t, { ...article, body: [{ parts: [{ text }], quote: text, start: 0, end: 13 }] }, undefined, true, device);
    await page.setViewportSize({ width: 393, height: 844 });
    await page.goto("https://reader.test/r/abc123");
    const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
    const point = await paragraph.evaluate(node => {
      const word = document.createRange();
      word.setStart(node.firstChild!, 4);
      word.setEnd(node.firstChild!, 9);
      const bounds = word.getBoundingClientRect();
      return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    });
    const input = await page.context().newCDPSession(page);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.waitForTimeout(750);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const zen = page.getByRole("dialog", { name: "专注摘录" });
    if (device !== "iPhone") {
      await zen.waitFor();
      assert.equal(await page.evaluate(() => String(window.getSelection())), "");
      return;
    }
    assert.equal(await zen.isVisible(), false);
    assert.notEqual(await paragraph.evaluate(node => getComputedStyle(node).userSelect), "none");
    await page.mouse.dblclick(point.x, point.y);
    assert.equal(await page.evaluate(() => String(window.getSelection()).trim()), "small");
    const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
    await page.getByRole("button", { name: "划线", exact: true }).tap();
    const body = new URLSearchParams((await post).postData()!);
    assert.equal(body.get("field"), "translation");
    assert.deepEqual(JSON.parse(body.get("ranges")!), [{ start: 3, end: 8, quote: "small" }]);
  });
}

test("native selection follows adjusted endpoints across marks and paragraphs and rejects mixed languages", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const body = [
    { quote: "甲 A B", parts: [{ text: "甲 A B" }], start: 0, end: 3 },
    { quote: "甲 A B", parts: [{ text: "甲 A B" }], start: 3, end: 6 },
  ];
  const saved = { ...mark, start: 1, end: 3 };
  const page = await openReader(t, { ...article, body, original: body, actions: { ...article.actions!, highlights: [saved] } });
  await page.goto("https://reader.test/r/abc123");
  const paragraphs = page.locator("#body-body [data-paragraph][tabindex]");
  const tools = page.getByRole("toolbar", { name: "选中文字操作" });
  await paragraphs.first().locator("mark").selectText();
  await tools.getByRole("button", { name: "取消划线" }).waitFor();
  await paragraphs.evaluateAll(([first, second]) => {
    window.getSelection()!.setBaseAndExtent(second!.firstChild!, 3, first!.querySelector("mark")!.firstChild!, 2);
  });
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await tools.getByRole("button", { name: "划线", exact: true }).click();
  const ranges = JSON.parse(new URLSearchParams((await post).postData()!).get("ranges")!);
  assert.deepEqual(ranges, [{ start: 2, end: 5, quote: "B\n甲 A" }]);
  await tools.waitFor({ state: "hidden" });

  await page.getByRole("button", { name: "阅读模式" }).click();
  await page.getByRole("button", { name: "双语对照" }).click();
  await paragraphs.nth(3).waitFor();
  await paragraphs.first().selectText();
  await tools.waitFor();
  await paragraphs.evaluateAll(([first, , third]) => {
    window.getSelection()!.setBaseAndExtent(first!.firstChild!, 0, third!.firstChild!, 1);
  });
  await tools.waitFor({ state: "hidden" });
  assert.ok(await page.evaluate(() => window.getSelection()!.toString().includes("甲 A B")));
});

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
    await page.goto("https://reader.test/settings");
    await page.getByRole("heading", { name: "账户设置" }).waitFor();
    const settings = await edges(page.getByRole("main"));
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
    const mismatches = Object.entries({ list, header, categories, settings, relocation, body, progress, sync: syncEdges, zen, excerpt, answer }).filter(([, [left, right]]) => left !== expected[0] || right !== expected[1]);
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
  const models: string[] = [];
  await page.route("https://api.openai.com/v1/responses", route => {
    const request = route.request();
    assert.equal(request.headers().authorization, "Bearer sample-key");
    const { model, stream } = request.postDataJSON();
    assert.equal(stream, true);
    models.push(model);
    const text = model === "gpt-5.4" ? lesson : "当时在下雨。";
    const response = { output: [{ type: "message", content: [{ type: "output_text", text }] }] };
    return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "response.completed", response })}\n\n` });
  });
  const submissions: Array<Array<string | null>> = [];
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: true, openaiAvailable } }));
  await page.route("https://reader.test/read/highlight/abc123", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
    const body = new URLSearchParams(request.postData() || "");
    const action = body.get("action");
    submissions.push([action, body.get("provider"), body.get("direct")]);
    if (!openaiAvailable) return route.fulfill({ status: 503, json: { error: "解释暂不可用。" } });
    return route.fulfill({ json: { direct: { kind: "openai", apiKey: "sample-key" } } });
  });
  const account = page.getByRole("link", { name: "账户", exact: true });
  const home = page.getByRole("link", { name: "首页", exact: true });
  const domestic = page.getByRole("radio", { name: "302.AI", exact: true });
  const official = page.getByRole("radio", { name: "OpenAI", exact: true });
  await page.goto("https://reader.test/reader");
  await account.click();
  await page.waitForURL("https://reader.test/settings");
  await page.getByRole("heading", { name: "账户设置" }).waitFor();
  await page.getByRole("radiogroup", { name: "AI 服务" }).waitFor();
  assert.ok(await domestic.isChecked());
  assert.ok(await page.getByRole("button", { name: "退出登录" }).isVisible());
  assert.equal(await page.getByRole("dialog").count(), 0);
  await domestic.press("ArrowDown");
  assert.ok(await official.isChecked());
  await page.getByText("302.AI", { exact: true }).click();
  assert.ok(await domestic.isChecked());
  await page.getByText("OpenAI", { exact: true }).click();
  assert.ok(await official.isChecked());
  await page.reload();
  await official.waitFor();
  assert.ok(await official.isChecked());
  await home.click();

  await page.getByRole("link", { name: "归途", exact: true }).click();
  const paragraph = page.locator("#body-body[data-hold] [data-paragraph]");
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.locator("#explanation-text").getByText("当时在下雨。").waitFor();
  await page.getByRole("button", { name: "关闭解释" }).click();
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await page.getByRole("button", { name: "隐藏假名" }).waitFor();
  assert.deepEqual(submissions, [
    ["explain", "openai", "1"],
    ["study", "openai", "1"],
  ]);
  assert.deepEqual(models, ["gpt-6-luna", "gpt-5.4"]);
  assert.ok(!(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]))).includes("sample-key"));

  openaiAvailable = false;
  await page.goto("https://reader.test/reader");
  await account.click();
  assert.ok(await official.isDisabled());
  assert.ok(await official.isChecked());
  await page.getByText(/OpenAI 暂不可用。/).waitFor();
  await home.click();
  await page.getByRole("link", { name: "归途", exact: true }).click();
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.getByRole("button", { name: "复制摘录" }).waitFor();
  assert.deepEqual(submissions.slice(2), [["explain", "openai", "1"]]);
  assert.equal(models.length, 2);
});

test("switching after an AI failure reuses the excerpt once, only on request, without changing settings", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "雨だった。";
  const page = await openReader(t, { ...article, lang: "ja", body: [{ quote, parts: [{ text: quote }], start: 0, end: quote.length }] });
  await page.setViewportSize({ width: 320, height: 568 });
  const requests: string[] = [];
  const ranges: string[] = [];
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: true, openaiAvailable: true } }));
  await page.route("https://reader.test/read/highlight/abc123", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fallback();
    const body = new URLSearchParams(request.postData() || "");
    const action = body.get("action");
    ranges.push(body.get("ranges")!);
    if (body.get("provider") === "openai") {
      assert.equal(body.get("direct"), "1");
      return route.fulfill({ json: { direct: { kind: "openai", apiKey: "sample-key" } } });
    }
    assert.equal(body.get("provider"), "ai302");
    assert.equal(body.has("direct"), false);
    requests.push("302.AI");
    if (action === "study") return route.fulfill({ status: 502, json: { error: "AI 服务额度不足，请联系管理员。" } });
    return route.fulfill({ json: { explanation: "当时在下雨。" } });
  });
  await page.route("https://api.openai.com/v1/responses", route => {
    requests.push("OpenAI");
    if (route.request().postDataJSON().model === "gpt-6-luna") return route.fulfill({ status: 403, json: { error: { code: "unsupported_country_region_territory", message: "private diagnostic" } } });
    const text = '["ja","だった 表示过去。",["当时在下雨。"]]\n[1,"雨","あめ","名词","雨","雨が降る。","下雨。","怎么读？","读あめ。","",1,1]';
    return route.fulfill({ json: { output: [{ type: "message", content: [{ type: "output_text", text }] }] } });
  });
  for (const [service, action, other] of [
    ["OpenAI", "解释", "302.AI"],
    ["302.AI", "学习", "OpenAI"],
  ] as const) {
    requests.length = ranges.length = 0;
    await page.goto("https://reader.test/settings");
    const radio = page.getByRole("radio", { name: service, exact: true });
    await radio.check();
    await page.goto("https://reader.test/r/abc123");
    await page.locator("#body-body[data-hold] [data-paragraph]").press("Enter");
    await page.getByRole("button", { name: action, exact: true }).click();
    const failure = page.getByRole("alert").filter({ hasText: action === "解释" ? "地区" : "额度" });
    await failure.waitFor();
    assert.doesNotMatch(await failure.innerText(), /private diagnostic/);
    assert.deepEqual(requests, [service]);
    await page.getByRole("button", { name: `本次用 ${other} 重试` }).click();
    await page
      .locator(action === "解释" ? "#explanation-text p" : ".study-entry")
      .first()
      .waitFor();
    assert.deepEqual(requests, [service, other]);
    assert.equal(ranges.length, 2);
    assert.ok(ranges[0]?.includes(quote));
    assert.equal(ranges[0], ranges[1]);
    await page.goto("https://reader.test/settings");
    assert.ok(await radio.isChecked());
  }
});

test("returning from account settings restores the reader tab, page and scroll position", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  const readerUrl = "https://reader.test/reader?tab=likes&page=3";
  const items = Array.from({ length: 24 }, (_, index) => ({ ...article.item, code: `note${String(index).padStart(2, "0")}`, title: `收藏文章 ${index + 1}` }));
  await page.route("https://reader.test/api/read?tab=likes&page=3", route => route.fulfill({ json: { kind: "articles", items, hasMore: false } }));
  const account = page.getByRole("link", { name: "账户", exact: true });
  const title = page.getByRole("heading", { name: "账户设置" });
  await page.goto(readerUrl);
  await page.getByRole("link", { name: "收藏文章 24", exact: true }).waitFor();
  const position = await page.evaluate(async () => {
    window.scrollTo(0, 625);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return window.scrollY;
  });
  assert.equal(position, 625);

  await account.click();
  await title.waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await page.waitForURL(readerUrl);
  await page.waitForFunction(y => Math.abs(window.scrollY - y) < 1, position);
  assert.equal(await page.getByRole("link", { name: "收藏", exact: true }).getAttribute("aria-current"), "page");

  await account.click();
  await title.waitFor();
  await page.goBack();
  await page.waitForURL(readerUrl);
  await page.waitForFunction(y => Math.abs(window.scrollY - y) < 1, position);
});

test("direct settings distinguish session failure from a guest and offer a safe route home", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  let session: { authenticated?: boolean } = {};
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: session }));
  await page.goto("https://reader.test/settings");
  assert.match((await page.getByRole("alert").textContent()) ?? "", /无法确认登录状态。/);
  assert.equal(await page.getByRole("link", { name: "登录", exact: true }).count(), 0);
  assert.equal(await page.getByRole("radio").count(), 0);

  session = { authenticated: false };
  await page.getByRole("button", { name: "重试", exact: true }).click();
  const login = page.getByRole("link", { name: "登录", exact: true });
  assert.equal(await login.getAttribute("href"), "/auth?next=%2Fsettings");
  assert.equal(await page.getByRole("button", { name: "退出登录", exact: true }).count(), 0);
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await page.waitForURL("https://reader.test/reader");
  await page.getByRole("banner").waitFor();
  assert.equal(await login.getAttribute("href"), "/auth?next=%2Freader");
});

test("logout requires confirmation and returns to the reader as a guest", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  let authenticated = true;
  const logoutMethods: string[] = [];
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated } }));
  await page.route("https://reader.test/logout", route => {
    logoutMethods.push(route.request().method());
    authenticated = false;
    return route.fulfill({ status: 303, headers: { Location: "/reader" } });
  });
  await page.goto("https://reader.test/settings");
  const logout = page.getByRole("button", { name: "退出登录", exact: true });
  const cancel = page.getByRole("button", { name: "取消", exact: true });
  const confirm = page.getByRole("button", { name: "确认退出", exact: true });
  await logout.press("Enter");
  await cancel.waitFor();
  assert.ok(await cancel.evaluate(node => node === document.activeElement));
  await page.keyboard.press("Enter");
  await logout.waitFor();
  assert.equal(await confirm.count(), 0);

  await logout.press("Enter");
  await confirm.press("Escape");
  assert.ok(await logout.evaluate(node => node === document.activeElement));
  assert.deepEqual(logoutMethods, []);

  await logout.click();
  await confirm.click();
  await page.waitForURL("https://reader.test/reader");
  await page.getByRole("link", { name: "登录", exact: true }).waitFor();
  assert.deepEqual(logoutMethods, ["POST"]);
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
