import assert from "node:assert/strict";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { chromium, type Locator } from "playwright-core";
import { readLogin } from "../src/server/auth.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";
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

function holdResponse() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  return { pending, release };
}

async function edges(element: Locator) {
  await element.waitFor();
  return element.evaluate(node => {
    const { left, right } = node.getBoundingClientRect();
    return [left, right];
  });
}

const testLinks = Object.fromEntries(["wordbook", "highlights", "favorites"].map((scope, i) => [scope, "https://reader.test/api/collections/" + scope + "?key=" + String(i + 1).repeat(64)]));

async function openReader(t: TestContext, article: ReaderArticle, hasTouch = false, userAgent?: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ hasTouch, userAgent, isMobile: Boolean(userAgent) });
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== "https://reader.test") return route.abort();
    if (/^\/(?:reader|e-reader|(?:e-reader\/)?(?:r\/abc123|settings))$/.test(pathname)) return route.fulfill({ path: "dist/client/_shell.html" });
    if (pathname.startsWith("/assets/")) return route.fulfill({ path: join("dist/client", pathname) });
    if (pathname === "/api/r/abc123") return route.fulfill({ json: article });
    if (pathname === "/api/read") return route.fulfill({ json: { kind: "articles", items: [article.item], hasMore: false } });
    if (pathname === "/api/collection-links") return route.fulfill({ json: { links: testLinks } });
    if (pathname === "/api/session") return route.fulfill({ json: { authenticated: true } });
    if (pathname === "/api/progress/abc123") return route.fulfill({ json: { progress: 0.6 } });
    if (pathname === "/read/highlight/abc123") {
      if (request.method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
      return route.fulfill({ json: { explanation: "它先听见了船的声音。" } });
    }
    return route.abort();
  });

  return page;
}

for (const [device, userAgent, zenHold] of [
  ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/18.7 Mobile/15E148 Safari/604.1", false],
  ["Android Chrome", "Mozilla/5.0 (Linux; Android 12; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36", false],
  ["Silk on the standard path", "Kindle Silk/80.0", false],
  ["Silk on the Kindle path", "Kindle Silk/80.0", true],
  ["iPhone on the Kindle path", "iPhone", true],
  ["Unbranded reader", "Mozilla/5.0 (Linux; Android 12; en-us) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/144.0.7559.0 Mobile", true],
] as const) {
  test(`${device} long press uses the expected selection tools`, { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
    const text = "One small step.";
    const page = await openReader(t, { ...article, body: [{ parts: [{ text }], quote: text, start: 0, end: 13 }] }, true, userAgent);
    if (zenHold)
      await page.addInitScript(() => {
        window.getSelection = () => null;
      });
    await page.setViewportSize({ width: 393, height: 844 });
    await page.goto(zenHold ? "https://reader.test/e-reader/r/abc123" : "https://reader.test/r/abc123");
    assert.equal(await page.locator("html").evaluate(node => node.classList.contains("kindle-scribe")), zenHold);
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
    if (zenHold) {
      await zen.waitFor({ timeout: 1500 });
      assert.equal(await paragraph.evaluate(node => getComputedStyle(node).userSelect), "none");
      const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
      await zen.getByRole("button", { name: "划线", exact: true }).tap();
      const saved = new URLSearchParams((await post).postData()!);
      assert.equal(saved.get("action"), "highlight");
      assert.equal(saved.get("field"), "translation");
      assert.equal(saved.get("quote"), text);
      assert.equal(await page.evaluate(() => window.getSelection()), null);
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

test("a long excerpt allows keyboard selection and indicates unread text until the end", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/e-reader/r/abc123");
  await page.locator("#body-body [data-paragraph][tabindex]").press("Enter");
  const dialog = page.getByRole("dialog", { name: "专注摘录" });
  await dialog.waitFor();
  await page.keyboard.press("Space");
  assert.equal(await dialog.locator('[aria-pressed="true"]').count(), 1);
  const more = dialog.getByText("下方还有内容");
  await more.waitFor();
  const preview = dialog.locator("#body-preview-scroll");
  await preview.evaluate(node => (node.scrollTop = node.scrollHeight));
  await more.waitFor({ state: "hidden" });
  await preview.evaluate(node => (node.scrollTop = 0));
  await more.waitFor();
});

test("remote progress appears over the article without moving the reading position", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("eink-progress:abc123", "0.1"));
  const main = page.getByRole("main");
  const offer = page.getByRole("region", { name: "阅读进度同步" });
  const layout = () =>
    main.evaluate(node => ({
      paragraphTop: node.querySelector("[data-paragraph]")!.getBoundingClientRect().top,
      scrollTop: node.scrollTop,
      height: node.clientHeight,
      scrollHeight: node.scrollHeight,
      percent: document.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow"),
    }));
  for (const [prefix, width, height] of [
    ["", 320, 568],
    ["/e-reader", 540, 664],
  ] as const) {
    const progress = holdResponse();
    await page.route("https://reader.test/api/progress/abc123", async route => {
      await progress.pending;
      await route.fulfill({ json: { progress: 1 } });
    });
    await page.setViewportSize({ width, height });
    await page.goto("https://reader.test" + prefix + "/r/abc123");
    await page.locator(".progress:not([data-start])").waitFor();
    const before = await layout();
    assert.ok(before.scrollTop > 0);
    progress.release();
    await offer.waitFor();
    assert.deepEqual(await layout(), before);
    for (const state of ["hidden", "visible"] as const) {
      await page.touchscreen.tap(width / 2, height / 2);
      await offer.waitFor({ state });
      assert.deepEqual(await layout(), before);
    }
    await offer.getByRole("button", { name: "留在这里" }).tap();
    await offer.waitFor({ state: "hidden" });
    assert.deepEqual(await layout(), before);
  }
});

test("remote progress choices keep the current position or jump to the displayed percentage", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  const main = page.getByRole("main");
  await page.getByRole("button", { name: "留在这里" }).click();
  assert.equal(await main.evaluate(node => node.scrollTop), 0);
  await page.reload();
  await page.getByRole("button", { name: "跳到 60%" }).click();
  await page.waitForFunction(() => {
    const node = document.querySelector("main")!;
    return Math.abs(node.scrollTop - 0.6 * (node.scrollHeight - node.clientHeight)) < 1;
  });
});

test("bilingual illustrations keep the full width of the scrolling column", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const image = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100'/>";
  const page = await openReader(t, { ...article, body: [{ ...article.body[0], parts: [{ image }, { text: quote }] }], original: article.body });
  await page.goto("https://reader.test/r/abc123");
  for (const mode of ["译文", "双语对照"]) {
    await page.getByRole("button", { name: "阅读模式" }).click();
    await page.getByRole("button", { name: mode, exact: true }).click();
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: 568 });
      assert.deepEqual(await edges(page.locator("#body-body img")), [0, width]);
    }
  }
});

test("a short article leaves its context visible above the text menu", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const text = quote.slice(0, 50);
  const page = await openReader(t, { ...article, body: [{ parts: [{ text }], quote: text, start: 0, end: text.length }] });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
  await paragraph.evaluate(node => window.getSelection()!.setBaseAndExtent(node.firstChild!, 0, node.firstChild!, 2));
  const menu = await page.getByRole("toolbar").boundingBox();
  assert.ok(menu && menu.y >= (await paragraph.evaluate(node => node.getBoundingClientRect().bottom)));
});

test("a pending highlight leaves the bookmark usable and reports each action separately", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const actions = { ...article.actions!, favorite: false };
  const page = await openReader(t, { ...article, actions });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const highlightRequest = holdResponse();
  const favoriteRequest = holdResponse();
  await page.route(/\/read\/(highlight|favorite)\/abc123$/, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
    if (route.request().url().endsWith("/read/highlight/abc123")) {
      await highlightRequest.pending;
      return route.fulfill({ json: { highlights: [] } });
    }
    await favoriteRequest.pending;
    actions.favorite = true;
    return route.fulfill({ json: { favorite: true } });
  });
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body [data-paragraph][tabindex]").evaluate(node => window.getSelection()!.setBaseAndExtent(node.firstChild!, 0, node.firstChild!, 2));
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await page.getByRole("button", { name: "划线", exact: true }).click();
  await post;
  const bookmark = page.getByRole("button", { name: "收藏", exact: true });
  assert.ok(await bookmark.isEnabled());
  const highlight = page.locator(".reader-toast .reader-spinner");
  await highlight.waitFor();
  assert.equal(await page.locator(".reader-toast .visually-hidden").textContent(), "划线中");
  await bookmark.click();
  const saving = page.getByRole("button", { name: "收藏中" });
  const spinner = saving.locator(".reader-spinner");
  await spinner.waitFor();
  assert.ok(await saving.isDisabled());
  assert.equal(await saving.innerText(), "");
  assert.ok(await highlight.isVisible());
  const animation = () => spinner.evaluate(node => getComputedStyle(node, "::after").animationName);
  assert.equal(await animation(), "reader-spin");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await animation(), "none");
  assert.ok(await spinner.isVisible());
  favoriteRequest.release();
  await page.getByRole("button", { name: "取消收藏" }).waitFor();
  assert.ok(await highlight.isVisible());
  highlightRequest.release();
  await highlight.waitFor({ state: "hidden" });
});

test("guest verification explains automatic submission before saving the article", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  let authenticated = false;
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated } }));
  const verification = holdResponse();
  await page.route("https://reader.test/read/favorite/abc123", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { authenticated, csrf: "test" } });
    await verification.pending;
    const form = new URLSearchParams(route.request().postData()!);
    if (form.get("pin") !== "654321") return route.fulfill({ status: 401, json: { error: "密码错误", requiresPin: true } });
    authenticated = true;
    return route.fulfill({ json: { favorite: true } });
  });
  await page.goto("https://reader.test/r/abc123");
  await page.getByRole("button", { name: "收藏", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "收藏验证" });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /验证后收藏这篇文章/);
  assert.match(await dialog.innerText(), /6 位密码.*自动提交/);
  const slots = dialog.locator(".pin-slots");
  const before = await slots.boundingBox();
  await dialog.locator("input").fill("123456");
  await dialog.locator(".reader-spinner").waitFor();
  assert.deepEqual(await slots.boundingBox(), before);
  verification.release();
  await dialog.getByText("密码错误").waitFor();
  assert.match(await dialog.innerText(), /验证后收藏这篇文章/);
  await dialog.locator("input").fill("654321");
  await dialog.waitFor({ state: "hidden" });
  await page.locator("#body-body [data-paragraph][tabindex]").selectText();
  await page.getByRole("button", { name: "划线", exact: true }).waitFor();
});

test("relocation keeps the update action next to the old quote and out of the article", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`https://reader.test/r/abc123?relocate=${mark.id}`);
  const bar = page.getByRole("region", { name: "重新定位划线" });
  await bar.waitFor();
  const update = bar.getByRole("button", { name: "更新划线" });
  assert.ok(await update.isDisabled());
  await page.locator("#body-body [data-paragraph][tabindex]").evaluate(node => window.getSelection()!.setBaseAndExtent(node.firstChild!, 0, node.firstChild!, 3));
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await update.click();
  const form = new URLSearchParams((await post).postData()!);
  assert.equal(form.get("action"), "relocate");
  assert.equal(form.get("id"), mark.id);
  assert.deepEqual(JSON.parse(form.get("ranges")!), [{ start: 0, end: 3, quote: quote.slice(0, 3) }]);
});

test("Reader editions keep their own home and login paths without a switch in settings", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: false } }));
  await page.goto("https://reader.test/settings");
  const editionSwitch = page.getByRole("link", { name: /切换到/ });
  const home = page.getByRole("link", { name: "首页", exact: true });
  assert.equal(await home.getAttribute("href"), "/reader");
  assert.equal(await editionSwitch.count(), 0);
  await page.goto("https://reader.test/e-reader");
  await page.waitForURL("https://reader.test/e-reader");
  const login = page.getByRole("link", { name: "登录" });
  assert.equal(await login.getAttribute("href"), "/e-reader/auth?next=%2Fe-reader");
  assert.equal(await page.locator("html.kindle-scribe").count(), 1);
  await page.getByRole("link", { name: "书刊", exact: true }).click();
  await page.waitForURL("https://reader.test/e-reader?tab=reading");
  await page.reload();
  assert.equal(await login.getAttribute("href"), "/e-reader/auth?next=%2Fe-reader%3Ftab%3Dreading");
  await page.getByRole("link", { name: "全部", exact: true }).click();
  await page.waitForURL("https://reader.test/e-reader");
  const item = page.locator("a.item-link").first();
  assert.equal(await item.getAttribute("href"), "/e-reader/r/abc123");
  await item.click();
  await page.waitForURL("https://reader.test/e-reader/r/abc123");
  const track = page.locator(".progress-track");
  assert.equal(await track.evaluate(node => getComputedStyle(node).backgroundColor), "rgb(221, 221, 221)");
  assert.equal(await track.locator(".progress-bar").evaluate(node => getComputedStyle(node).backgroundColor), "rgb(0, 0, 0)");
  await page.reload();
  await page.locator("#body-body").waitFor();
  await page.goBack();
  await page.waitForURL("https://reader.test/e-reader");
  await page.getByRole("link", { name: "账户", exact: true }).click();
  await page.waitForURL("https://reader.test/e-reader/settings");
  assert.equal(await login.getAttribute("href"), "/e-reader/auth?next=%2Fe-reader%2Fsettings");
  assert.equal(await page.getByRole("link", { name: "划线", exact: true }).count(), 0);
  await page.goto("https://reader.test/e-reader/settings?view=highlights");
  await page.getByText("登录后查看划线").waitFor();
  assert.equal(await login.getAttribute("href"), "/e-reader/auth?next=%2Fe-reader%2Fsettings%3Fview%3Dhighlights");
  await page.getByRole("link", { name: "返回设置" }).click();
  assert.equal(await home.getAttribute("href"), "/e-reader");
  assert.equal(await editionSwitch.count(), 0);
  await home.click();
  await page.waitForURL("https://reader.test/e-reader");
  await page.goto("https://reader.test/reader");
  await page.waitForURL("https://reader.test/reader");
  assert.equal(await item.getAttribute("href"), "/r/abc123");
  assert.equal(await page.locator("html.kindle-scribe").count(), 0);
});

test("category selection slides with navigation and stays instant on e-readers or with reduced motion", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 393, height: 844 });
  const tabs = page.getByRole("navigation", { name: "阅读分类" });
  const current = tabs.locator('[aria-current="page"]');
  const lens = tabs.locator(".category-lens");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("https://reader.test/reader");
  const [start] = await edges(current);
  assert.deepEqual(await edges(lens), await edges(current));
  await lens.evaluate(node => {
    function pauseSlide(event: Event) {
      if (!(event instanceof TransitionEvent) || event.pseudoElement || event.propertyName !== "transform") return;
      node.removeEventListener("transitionrun", pauseSlide);
      for (const motion of node.getAnimations()) {
        motion.pause();
        motion.currentTime = 60;
      }
    }
    node.addEventListener("transitionrun", pauseSlide);
  });
  await tabs.getByRole("link", { name: "收藏" }).tap();
  await page.waitForURL("https://reader.test/reader?tab=likes");
  await page.waitForFunction(() => document.getAnimations().some(animation => animation.playState === "paused"));
  const [middle] = await edges(lens);
  assert.ok(start! < middle! && middle! < (await edges(current))[0]!);
  await tabs.getByRole("link", { name: "书刊" }).tap();
  await page.waitForURL("https://reader.test/reader?tab=reading");
  await lens.evaluate(node => node.getAnimations().forEach(animation => animation.finish()));
  const target = await edges(current);
  (await edges(lens)).forEach((edge, i) => assert.ok(Math.abs(edge - target[i]!) < 1));

  for (const path of ["e-reader", "reader"]) {
    await page.emulateMedia({ reducedMotion: path === "reader" ? "reduce" : "no-preference" });
    await page.goto("https://reader.test/" + path);
    await tabs.getByRole("link", { name: "书刊" }).tap();
    await page.waitForURL("https://reader.test/" + path + "?tab=reading");
    assert.equal(await lens.isVisible(), false);
    assert.equal(await current.innerText(), "书刊");
    assert.equal(await tabs.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
  }
});

test("article loading pulses until the response arrives and respects reduced motion", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route("https://reader.test/api/r/abc123", async route => {
    await pending;
    await route.fulfill({ json: article });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("https://reader.test/e-reader/r/abc123");
  const status = page.getByRole("status");
  assert.equal(await status.textContent(), "正在加载…");
  const rings = status.locator('[aria-hidden="true"]');
  await rings.waitFor();
  assert.equal(await rings.evaluate(node => node.getAnimations({ subtree: true }).length), 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await rings.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
  release();
  await page.locator("#body-body").waitFor();
  assert.equal(await rings.count(), 0);
});

test("Kindle touch events alone can refine and save a highlight without a native selection", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const text = "潮水缓慢地推着岸边的木桩。雾还没散。\n渡口亮着一盏灯。";
  const page = await openReader(t, { ...article, body: [{ parts: [{ text }], quote: text, start: 0, end: text.length - 1 }] }, true, "Mozilla/5.0 (Linux; Android 9; Kindle Build/1.0) AppleWebKit/537.36 (KHTML, like Gecko) Silk/80.4.14 like Chrome/80.0.3987.119 Safari/537.36");
  await page.addInitScript(() => {
    window.getSelection = () => null;
    // PointerEvent exists, but the reader receives only the touch stream.
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
      window.addEventListener(type, event => event.stopImmediatePropagation(), true);
    }
  });
  await page.setViewportSize({ width: 540, height: 664 });
  await page.goto("https://reader.test/e-reader/r/abc123");
  const input = await page.context().newCDPSession(page);
  const zen = page.getByRole("dialog", { name: "专注摘录" });
  async function start(target: Locator) {
    const point = await target.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      return { x: bounds.left + 15, y: bounds.top + bounds.height / 2 };
    });
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    return point;
  }
  async function hold(target: Locator) {
    await start(target);
    await page.waitForTimeout(700);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
  await start(paragraph);
  await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
  assert.equal(await zen.isVisible(), false);
  const point = await start(paragraph);
  await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, x: point.x + 50 }] });
  await page.waitForTimeout(600);
  await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await zen.isVisible(), false);
  await hold(paragraph);
  await zen.waitFor({ timeout: 1500 });
  assert.match(await zen.innerText(), /整段/);
  await hold(zen.locator('[data-line="0"]'));
  await hold(zen.locator('[data-sentence="0"]'));
  await zen.locator('[data-char="0"]').tap();
  assert.match(await zen.innerText(), /已选 1 字/);
  await zen.locator('[data-char="1"]').tap();
  assert.match(await zen.innerText(), /已选 2 字/);
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await zen.getByRole("button", { name: "划线", exact: true }).tap();
  const saved = new URLSearchParams((await post).postData()!);
  assert.equal(saved.get("action"), "highlight");
  assert.deepEqual(JSON.parse(saved.get("ranges")!), [{ start: 0, end: 2, quote: "潮水" }]);
});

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
  await tools.getByRole("button", { name: "移除划线" }).waitFor();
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

test("native reverse drag leaves the text clear until release and closes on collapse", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  await page.getByRole("region", { name: "阅读进度同步" }).waitFor();
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
  const tools = page.getByRole("toolbar", { name: "选中文字操作" });
  const { left, right, y } = await paragraph.evaluate(node => {
    const range = document.createRange();
    range.setStart(node.firstChild!, 0);
    range.setEnd(node.firstChild!, 7);
    const rect = range.getBoundingClientRect();
    return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
  });
  await page.mouse.move(right - 1, y);
  await page.mouse.down();
  await page.mouse.move(left + 1, y, { steps: 8 });
  await page.waitForFunction(text => String(window.getSelection()) === text, quote.slice(0, 7));
  assert.equal(await tools.isVisible(), false);
  await page.mouse.up();
  await tools.waitFor();
  await page.evaluate(() => window.getSelection()!.collapseToStart());
  await tools.waitFor({ state: "hidden" });
});

test("native paragraph boundary selection submits the chosen repeated paragraph", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const text = "甲 A B";
  const body = [0, 3].map(start => ({ quote: text, parts: [{ text }], start, end: start + 3 }));
  const page = await openReader(t, { ...article, body });
  await page.goto("https://reader.test/r/abc123");
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]").last();
  await paragraph.evaluate(node => window.getSelection()!.setBaseAndExtent(node.parentNode!, 2, node.parentNode!, 1));
  assert.equal(await page.evaluate(() => String(window.getSelection()).trim()), text);
  const highlight = page.getByRole("toolbar", { name: "选中文字操作" }).getByRole("button", { name: "划线", exact: true });
  await highlight.waitFor();
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await highlight.click();
  assert.deepEqual(JSON.parse(new URLSearchParams((await post).postData()!).get("ranges")!), [{ start: 3, end: 6, quote: text }]);
});

test("touch selection keeps reader actions away from the system menu and saves the adjusted range", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 393, height: 844 });
  await page.goto("https://reader.test/r/abc123");
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
  const tools = page.getByRole("toolbar", { name: "选中文字操作" });
  await paragraph.tap({ position: { x: 20, y: 12 } });
  const scrollTop = await page.locator("main").evaluate(node => node.scrollTop);
  const select = async (y: number) => {
    const offsets = await page.evaluate(y => {
      const start = document.caretRangeFromPoint(110, 380)!;
      const end = document.caretRangeFromPoint(240, y)!;
      window.getSelection()!.setBaseAndExtent(start.startContainer, start.startOffset, end.startContainer, end.startOffset);
      return { start: start.startOffset, end: end.startOffset };
    }, y);
    await tools.waitFor();
    const selected = quote.slice(offsets.start, offsets.end);
    assert.equal(await page.evaluate(() => String(window.getSelection())), selected);
    assert.equal(await page.locator("main").evaluate(node => node.scrollTop), scrollTop);
    return { ...offsets, quote: selected };
  };
  await select(480);
  const menu = await tools.boundingBox();
  const rangeBottom = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
  assert.ok(menu && menu.y >= rangeBottom + 80 && menu.y + menu.height <= 844);
  assert.ok(Math.abs(menu.x + menu.width / 2 - 393 / 2) < 1);
  const adjusted = await select(740);
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('[aria-label="选中文字操作"]')!.getBoundingClientRect();
    return toolbar.top >= 0 && toolbar.bottom < window.getSelection()!.getRangeAt(0).getBoundingClientRect().top - 80;
  });
  const post = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/read/highlight/abc123"));
  await tools.getByRole("button", { name: "划线", exact: true }).tap();
  assert.deepEqual(JSON.parse(new URLSearchParams((await post).postData()!).get("ranges")!), [adjusted]);
});

test("a screen-spanning touch selection keeps both endpoints accessible", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
  await paragraph.tap({ position: { x: 20, y: 12 } });
  const endpoints = await paragraph.evaluate(node => {
    const main = document.querySelector("main")!;
    main.scrollTop = node.getBoundingClientRect().top - 68;
    const start = document.caretRangeFromPoint(120, 83)!;
    const end = document.caretRangeFromPoint(200, 530)!;
    window.getSelection()!.setBaseAndExtent(start.startContainer, start.startOffset, end.startContainer, end.startOffset);
    const rect = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
  const menu = await page.getByRole("toolbar", { name: "选中文字操作" }).boundingBox();
  assert.ok(menu && menu.y > endpoints.top + 80 && menu.y + menu.height < endpoints.bottom - 80);
});

test("native toolbar uses available space below a short selection in a shallow viewport", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 220 });
  await page.goto("https://reader.test/r/abc123");
  await page.getByRole("region", { name: "阅读进度同步" }).waitFor();
  await page.locator("#body-body [data-paragraph][tabindex]").evaluate(node => {
    document.querySelector("main")!.scrollTop = 15;
    window.getSelection()!.setBaseAndExtent(node.firstChild!, 0, node.firstChild!, 4);
  });
  const tools = page.getByRole("toolbar", { name: "选中文字操作" });
  const menu = await tools.boundingBox();
  const text = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
  assert.ok(menu && menu.y > text && menu.y + menu.height <= 220);
});

test("scrolling past a native selection dismisses its toolbar without clearing browser text", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body [data-paragraph][tabindex]").evaluate(node => window.getSelection()!.setBaseAndExtent(node.firstChild!, 0, node.firstChild!, 4));
  const tools = page.getByRole("toolbar", { name: "选中文字操作" });
  await tools.waitFor();
  await page.locator("main").evaluate(main => (main.scrollTop = 400));
  await tools.waitFor({ state: "hidden" });
  await page.locator("main").evaluate(main => (main.scrollTop = 0));
  await page.locator(".article-dock").waitFor();
  assert.equal(await tools.isVisible(), false);
  assert.equal(await page.evaluate(() => String(window.getSelection())), quote.slice(0, 4));
});

test("reader navigation restores keyboard focus without a ring around the control", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, original: article.body, originalTitle: "Original", originalLang: "en" });
  await page.goto("https://reader.test/r/abc123");
  for (const name of ["阅读模式", "分享", "相关文章"]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.press("Enter");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.ok(await button.evaluate(node => node === document.activeElement), name);
    assert.equal(await button.evaluate(node => getComputedStyle(node).outlineStyle), "none", name);
    assert.ok(await button.evaluate(node => parseFloat(getComputedStyle(node, "::after").borderBottomWidth) >= 2), name);
  }
});

for (const touch of [false, true]) {
  test(`reader controls keep focus without a lingering outline after ${touch ? "tap" : "click"}`, { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
    const page = await openReader(t, { ...article, original: article.body, originalTitle: "Original", originalLang: "en" }, touch);
    await page.setViewportSize({ width: 320, height: 568 });
    const activate = (control: Locator) => (touch ? control.tap() : control.click());
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto("https://reader.test/settings");
    await activate(button("退出登录"));
    const cancel = button("取消");
    await cancel.waitFor();
    assert.ok(await cancel.evaluate(node => node === document.activeElement));
    assert.equal(await cancel.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    await page.keyboard.press("Escape");
    const logout = button("退出登录");
    assert.ok(await logout.evaluate(node => node === document.activeElement));
    assert.equal(await logout.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    assert.equal(await logout.evaluate(node => getComputedStyle(node, "::after").borderBottomWidth), "2px");

    const link = button("只读链接");
    await activate(link);
    const copy = button("复制生词本接口地址");
    await activate(copy);
    assert.equal(await copy.evaluate(node => getComputedStyle(node, "::after").content), "none");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await link.evaluate(node => node === document.activeElement));
    assert.equal(await link.evaluate(node => getComputedStyle(node, "::after").borderBottomWidth), "2px");

    await page.route("https://reader.test/api/wordbook", route => route.fulfill({ json: { items: [], nextCursor: null } }));
    const wordbook = button("生词本");
    await activate(wordbook);
    await activate(button("关闭生词本"));
    await wordbook.waitFor();
    assert.ok(await wordbook.evaluate(node => node === document.activeElement));
    assert.equal(await wordbook.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    assert.equal(await wordbook.evaluate(node => getComputedStyle(node, "::after").content), "none");
    await wordbook.press("Enter");
    await button("关闭生词本").waitFor();
    await page.keyboard.press("Escape");
    await wordbook.waitFor();
    assert.ok(await wordbook.evaluate(node => node === document.activeElement));
    assert.equal(await wordbook.evaluate(node => getComputedStyle(node, "::after").borderBottomWidth), "2px");

    await page.goto("https://reader.test/r/abc123");
    const mode = button("阅读模式");
    await activate(mode);
    await activate(button("原文"));
    await page.getByRole("heading", { name: "Original" }).waitFor();
    assert.equal(await mode.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    assert.equal(await mode.evaluate(node => getComputedStyle(node, "::after").borderBottomWidth), "0px");
    await page.keyboard.press("Tab");
    assert.ok(await button("收藏").evaluate(node => node === document.activeElement));
    assert.ok(await button("收藏").evaluate(node => parseFloat(getComputedStyle(node, "::after").borderBottomWidth) >= 2));
  });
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
    const categories = await edges(page.locator(".list-dock"));
    assert.ok(
      await page.evaluate(() => {
        const bar = document.querySelector(".read-bar")!;
        const list = document.querySelector(".read-list")!;
        return bar.getBoundingClientRect().bottom === list.getBoundingClientRect().top && parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) === bar.getBoundingClientRect().height;
      }),
    );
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
    const dockTop = await page.getByRole("navigation", { name: "文章导航" }).evaluate(node => node.getBoundingClientRect().top);
    await paragraph.press("Enter");
    const zen = await edges(page.locator("#body-preview"));
    await page.getByRole("button", { name: "解释", exact: true }).click();
    const excerpt = await edges(page.locator("#explanation-quote"));
    const answer = await edges(page.locator("#explanation-text p"));
    const expected = [(width - column) / 2, (width + column) / 2];
    const mismatches = Object.entries({ list, header, categories, settings, relocation, body, progress, sync: syncEdges, zen, excerpt, answer }).filter(([, [left, right]]) => left !== expected[0] || right !== expected[1]);
    assert.deepEqual(mismatches, [], `Expected edges ${expected} at ${width}px. Use .reader-column or its shared width and gutter in src/reader/style.ts.`);
    assert.ok(syncBottom <= dockTop && dockTop - syncBottom < 12, "Keep the progress prompt directly above the fixed article dock");
    await page.getByRole("button", { name: "展开摘录" }).click();
    assert.deepEqual(await edges(page.locator("#explanation-quote")), body);
    assert.ok(await page.locator("#explanation-quote").evaluate(node => node.scrollHeight <= node.clientHeight + 1));
  }
});

test("explanations use only the Worker and ignore a legacy device preference", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "雨だった。";
  const page = await openReader(t, { ...article, lang: "ja", body: [{ quote, parts: [{ text: quote }], start: 0, end: quote.length }] });
  await page.setViewportSize({ width: 320, height: 568 });
  const external: string[] = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://reader.test") external.push(url.origin);
    return route.fallback();
  });
  const submissions: Array<Array<string | null>> = [];
  await page.route("https://reader.test/read/highlight/abc123", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { authenticated: true, csrf: "test" } });
    const body = new URLSearchParams(request.postData() || "");
    const action = body.get("action");
    submissions.push([action, body.get("provider"), body.get("fallback"), body.get("direct"), body.get("focus"), body.get("stream")]);
    const explanation = "当时在下雨。";
    return route.fulfill({ json: { explanation } });
  });
  const account = page.getByRole("link", { name: "账户", exact: true });
  const home = page.getByRole("link", { name: "首页", exact: true });
  await page.goto("https://reader.test/reader");
  await page.evaluate(() => localStorage.setItem("reader-ai-provider", "openai"));
  await account.click();
  await page.waitForURL("https://reader.test/settings");
  await page.getByRole("heading", { name: "账户设置" }).waitFor();
  await page.getByRole("button", { name: "退出登录" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "AI 服务" }).count(), 0);
  assert.equal(await page.getByRole("radio").count(), 0);
  assert.equal(await page.getByRole("dialog").count(), 0);
  await home.click();

  await page.getByRole("link", { name: "归途", exact: true }).click();
  const paragraph = page.locator("#body-body[data-hold] [data-paragraph]");
  await paragraph.press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.locator("#explanation-text").getByText("当时在下雨。").waitFor();
  await page.getByRole("button", { name: "关闭解释" }).click();

  assert.deepEqual(submissions, [["explain", null, null, null, null, "1"]]);
  assert.deepEqual(external, []);
});

test("wide explanation tables keep row labels visible and a long excerpt can be collapsed in place", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("https://reader.test/read/highlight/abc123", route => (route.request().method() === "GET" ? route.fallback() : route.fulfill({ json: { explanation: "## 词语对照\n\n| 原文 | 画面 | 节奏 | English |\n|---|---|---|---|\n| 渡口 | 清晨 | 舒缓 | ferry |" } })));
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body[data-hold] [data-paragraph]").press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  const table = page.getByRole("table");
  const label = table.getByText("渡口");
  const before = await edges(label);
  await table.evaluate(node => (node.scrollLeft = node.scrollWidth));
  assert.ok((await table.evaluate(node => node.scrollLeft)) > 0);
  assert.deepEqual(await edges(label), before);
  await page.getByRole("button", { name: "展开摘录" }).click();
  const collapse = page.getByRole("button", { name: "收起", exact: true });
  assert.ok(await collapse.evaluate(node => node.getBoundingClientRect().bottom <= window.innerHeight));
  await collapse.click();
  assert.ok(await label.evaluate(node => node.getBoundingClientRect().top > 0 && node.getBoundingClientRect().bottom <= window.innerHeight));
});

test("AI errors offer a retry of the same excerpt without asking for a service", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "雨だった。";
  const page = await openReader(t, { ...article, lang: "ja", body: [{ quote, parts: [{ text: quote }], start: 0, end: quote.length }] });
  await page.setViewportSize({ width: 320, height: 568 });
  const requests: URLSearchParams[] = [];
  await page.route("https://reader.test/read/highlight/abc123", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fallback();
    const body = new URLSearchParams(request.postData() || "");
    requests.push(body);
    if (requests.length === 1) return route.fulfill({ status: 503, json: { error: "AI 服务暂时无法响应。" } });
    return route.fulfill({ json: { explanation: "当时在下雨。" } });
  });
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body[data-hold] [data-paragraph]").press("Enter");
  await page.getByRole("button", { name: "解释", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "AI 服务暂时无法响应。" }).waitFor();
  assert.equal(requests.length, 1);
  assert.equal(await page.getByRole("button", { name: /本次用/ }).count(), 0);
  const copy = await page.getByRole("button", { name: "复制摘录" }).boundingBox();
  const retry = page.getByRole("button", { name: "重试", exact: true });
  const retryBox = await retry.boundingBox();
  assert.ok(copy && retryBox && retryBox.y <= copy.y, "Keep retry next to the error, before copying the excerpt");
  await retry.click();
  await page.locator("#explanation-text").getByText("当时在下雨。").waitFor();
  assert.equal(requests.length, 2);
  for (const body of requests) {
    assert.equal(body.has("provider"), false);
    assert.equal(body.has("direct"), false);
    assert.equal(body.has("fallback"), false);
    assert.ok(body.get("ranges")?.includes(quote));
  }
  assert.equal(requests[0].get("ranges"), requests[1].get("ranges"));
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

test("Zen ignores the retired context preference and retries a failed save without AI", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 320, height: 568 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.addInitScript(() => localStorage.setItem("reader-word-neighbors", "0"));
  await page.goto("https://reader.test/settings");
  await button("退出登录").waitFor();
  assert.equal(await page.getByText("生词收录").count(), 0);
  assert.equal(await page.getByRole("switch", { name: "附带相邻句" }).count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const writes: string[] = [];
  await page.route("https://reader.test/api/wordbook", route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("https://reader.test/read/highlight/abc123", route => {
    if (route.request().method() === "GET") return route.fallback();
    const body = new URLSearchParams(route.request().postData() || "");
    writes.push(body.get("action")!);
    assert.equal(body.has("neighbors"), false);
    assert.equal(body.has("provider"), false);
    assert.equal(body.has("stream"), false);
    return writes.length === 1 ? route.fulfill({ status: 503, json: { error: "保存失败" } }) : route.fulfill({ json: { saved: true, added: 0, wordIds: ["a"] } });
  });
  await page.goto("https://reader.test/e-reader/r/abc123");
  await page.locator("#body-body[data-hold] [data-paragraph]").first().press("Enter");
  await button("生词").waitFor();
  assert.equal(await page.locator("#word-disclosure").isVisible(), false);
  await button("生词").tap();
  await button("重试").tap();
  await page.getByText("该语境已收录").waitFor();
  assert.deepEqual(writes, ["save-word", "save-word"]);
  await button("关闭生词本").tap();
  await page.getByRole("dialog", { name: "专注摘录" }).waitFor();
});

test("a highlighted phrase is saved directly with its article range", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, actions: { ...article.actions!, highlights: [{ ...mark, start: 0, end: 4 }] } }, true);
  await page.route("https://reader.test/api/wordbook", route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body mark").first().tap();
  const post = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/read/highlight/abc123"));
  await page.getByRole("button", { name: "生词", exact: true }).tap();
  const data = new URLSearchParams((await post).postData()!);
  assert.equal(data.get("action"), "save-word");
  assert.equal(data.has("neighbors"), false);
  assert.equal(JSON.parse(data.get("ranges")!)[0].quote, quote.slice(0, 4));
  await page.getByRole("dialog", { name: "生词本" }).waitFor();
});

test("global search scrolls freely and keeps visible bylines interactive", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 393, height: 844 });
  const items = Array.from({ length: 20 }, (_, index) => ({ ...article.item, code: `book${index}`, source: "周刊", title: `文章 ${index}` }));
  await page.route("https://reader.test/api/read/search?**", route => route.fulfill({ json: { query: "文章", items, hasMore: false, nextCursor: null } }));
  await page.goto("https://reader.test/reader");
  await page.getByRole("button", { name: "搜索文章", exact: true }).click();
  const field = page.getByRole("searchbox");
  await field.fill("文章");
  await field.press("Enter");
  const pane = page.locator(".search-body");
  const byline = pane.locator(".meta").first();
  await byline.waitFor();
  assert.equal(await pane.evaluate(node => node.scrollTop), 0);
  const offset = await pane.evaluate(node => {
    const top = Math.round(node.querySelector(".meta")!.getBoundingClientRect().top - node.getBoundingClientRect().top) - 2;
    node.scrollTop = top;
    return top;
  });
  await pane.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await pane.evaluate(node => node.scrollTop), offset);
  assert.equal(await byline.evaluate(node => getComputedStyle(node).opacity), "1");
  const cancel = page.getByRole("button", { name: "取消搜索" });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await cancel.hover();
    assert.equal(await cancel.evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
    assert.equal(await pane.evaluate(node => node.scrollTop), offset);
  }
  await byline.click({ trial: true });
});

test("only the standard reader shows scroll shadows in share and delete dialogs", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  const items = [{ ...mark, quote, article: article.item, code: article.item.code, located: false }];
  await page.route("https://reader.test/api/read?tab=highlights**", route => route.fulfill({ json: { kind: "highlights", items, hasMore: false, available: true } }));
  for (const prefix of ["", "/e-reader"]) {
    await page.goto(`https://reader.test${prefix}/r/abc123`);
    await page.getByRole("button", { name: "分享", exact: true }).click();
    const share = await page.locator("#share-dialog .article-sheet-scroll").evaluate(node => getComputedStyle(node).backgroundImage.includes("gradient("));

    await page.goto(`https://reader.test${prefix}/settings?view=highlights`);
    await page.locator(".quote-row").click();
    await page.getByRole("button", { name: "移除划线", exact: true }).click();
    const excerpt = await page.locator(".highlight-delete-quote").evaluate(node => getComputedStyle(node).backgroundImage.includes("gradient("));
    assert.deepEqual({ share, excerpt }, { share: prefix === "", excerpt: prefix === "" });
  }
});

test("sharing a long article title shows only the link and actions without scrolling", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, item: { ...article.item, title: "一篇很长的文章标题".repeat(40) } });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("https://reader.test/r/abc123");
  await page.getByRole("button", { name: "分享", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "分享文章" });
  const body = sheet.locator(".article-sheet-scroll");
  const buttons = sheet.locator(".article-sheet-actions");
  const start = await buttons.boundingBox();
  assert.ok(start && start.y + start.height <= 320);
  assert.equal(await sheet.getByRole("heading").count(), 0);
  assert.equal(await body.evaluate(node => node.scrollHeight - node.clientHeight), 0);
  assert.equal(await body.evaluate(node => getComputedStyle(node, "::-webkit-scrollbar").display), "none");
  const link = sheet.getByRole("group", { name: "分享链接" });
  assert.equal(await link.textContent(), "https://reader.test/s/abc123");
  const box = await link.boundingBox();
  assert.ok(box && box.y + box.height <= start.y + 1);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.title = text;
        },
      },
    }),
  );
  await sheet.getByRole("button", { name: "复制链接" }).click();
  await sheet.getByRole("button", { name: "已复制" }).waitFor();
  assert.equal(await page.title(), "https://reader.test/s/abc123");
  assert.deepEqual(await buttons.boundingBox(), start);
});

test("login keypad supports touch, deletion, hardware input and retry without moving the keys", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  const env = { FAVORITE_PIN: "012345", FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef", FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => true }) } };
  const attempts: string[] = [];
  await page.route("https://reader.test/auth**", async route => {
    const req = route.request();
    if (req.method() === "POST") attempts.push(new URLSearchParams(req.postData()!).get("pin")!);
    const response = await readLogin(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
    // A redirected navigation would leave the intercepted reader.test fixture.
    if (response.status === 303) return route.fulfill({ contentType: "text/plain", body: response.headers.get("Location")! });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/auth?next=%2Freader");
  const key = (name: string) => page.getByRole("button", { name, exact: true });
  const erase = key("删除一位");
  const box = await erase.boundingBox();
  assert.ok(box && box.y + box.height <= 568 && box.height >= 44);
  await key("5").tap();
  assert.equal(await page.locator(".pin-slots .filled").count(), 1);
  await erase.tap();
  assert.equal(await erase.isDisabled(), true);
  await page.keyboard.type("11111");
  assert.deepEqual(attempts, []);
  await key("1").tap();
  await page.locator("#auth-error").waitFor();
  assert.deepEqual(attempts, ["111111"]);
  assert.deepEqual(await erase.boundingBox(), box);
  await page.setViewportSize({ width: 568, height: 320 });
  const landscape = await erase.boundingBox();
  assert.ok(landscape && landscape.y + landscape.height <= 320);
  await key("0").tap();
  assert.equal(await page.locator("#auth-error").textContent(), "");
  await page.keyboard.type("12345");
  await page.getByText("/reader", { exact: true }).waitFor();
  assert.deepEqual(attempts, ["111111", "012345"]);
});

test("global search restores paginated results, focus and scroll on browser and dock Back", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  const readerUrl = "https://reader.test/reader?tab=likes&page=3";
  const articleUrl = "https://reader.test/r/abc123?page=3";
  const keyword = "private search phrase";
  const replacement = "new search phrase";
  const requests: Array<[string, string | null]> = [];
  await page.route("https://reader.test/api/read/search?**", route => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get("q") || "";
    const cursor = params.get("cursor");
    requests.push([query, cursor]);
    const items = Array.from({ length: 18 }, (_, index) => ({ ...article.item, code: `${cursor ? "second" : "first"}${index}`, title: `${query} ${index + (cursor ? 19 : 1)}` }));
    if (cursor) items.splice(6, 0, article.item);
    else Object.assign(items[0]!, { title: "文章标题", snippet: "正文中的 " + query });
    const hasMore = query === keyword && !cursor;
    return route.fulfill({ json: { query, items, hasMore, nextCursor: hasMore ? "next" : null } });
  });

  await page.goto(readerUrl);
  await page.getByRole("link", { name: "归途", exact: true }).waitFor();
  const historyLength = await page.evaluate(() => history.length);
  const toolbarSearch = page.getByRole("button", { name: "搜索文章", exact: true });
  const dialog = page.getByRole("dialog", { name: "搜索文章" });
  const input = dialog.getByRole("searchbox", { name: "搜索全局文章" });
  const results = dialog.getByRole("region", { name: "搜索结果" });
  const result = results.getByRole("link", { name: "归途", exact: true });
  const trigger = await toolbarSearch.boundingBox();
  const tabs = await page.getByRole("navigation", { name: "阅读分类" }).boundingBox();
  assert.ok(trigger && tabs && trigger.x > tabs.x + tabs.width && trigger.y > 480);
  assert.equal(trigger.y + trigger.height / 2, tabs.y + tabs.height / 2);
  await page.keyboard.press("/");
  await input.waitFor();
  assert.ok(await input.evaluate(node => node === document.activeElement));
  const bar = await dialog.getByRole("search").boundingBox();
  assert.ok(bar && bar.width >= 220 && bar.height >= 44 && bar.y > 480);
  await input.fill(keyword);
  const acceptedImeEnter = await input.evaluate(node => {
    node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const enter = node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }));
    node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    return enter;
  });
  assert.equal(acceptedImeEnter, false);
  assert.deepEqual(requests, []);
  await input.press("Enter");
  await results.getByRole("link").first().waitFor();
  await results.getByText("正文中的 " + keyword, { exact: true }).waitFor();
  const first = await results.getByRole("link").first().boundingBox();
  assert.ok(first && first.y < 20, "Results should start without a summary header");
  assert.equal(await results.locator(".search-summary").count(), 0);
  await results.getByRole("button", { name: "加载更多" }).click();
  await result.waitFor();
  assert.deepEqual(requests, [
    [keyword, null],
    [keyword, "next"],
  ]);
  const draft = `${keyword} draft`;
  await input.fill(draft);
  const showing = dialog.getByText(`当前结果来自「${keyword}」`);
  assert.ok(await showing.isVisible());
  await result.evaluate(node => node.scrollIntoView({ block: "center" }));
  const scrollTop = await results.evaluate(node => node.scrollTop);
  assert.ok(scrollTop > 100);
  assert.equal(await results.evaluate(node => getComputedStyle(node, "::-webkit-scrollbar").display), "none");
  assert.equal(await page.evaluate(() => history.length), historyLength);

  for (const viaDock of [false, true]) {
    if (viaDock) await result.press("Enter");
    else await result.click();
    await page.waitForURL(articleUrl);
    const back = page.getByRole("button", { name: "返回", exact: true });
    await back.waitFor();
    assert.equal(await page.evaluate(() => history.length), historyLength + 1);
    assert.ok(!(await page.evaluate(() => JSON.stringify([location.href, history.state, sessionStorage, localStorage]))).includes(keyword));
    if (viaDock) await back.click();
    else await page.goBack();
    await page.waitForURL(readerUrl);
    await result.waitFor();
    assert.equal(await input.inputValue(), draft);
    assert.ok(await showing.isVisible());
    assert.equal(await results.evaluate(node => node.scrollTop), scrollTop);
    assert.ok(await result.evaluate(node => node === document.activeElement));
  }
  assert.equal(requests.length, 2);

  await input.fill(replacement);
  await dialog.getByRole("button", { name: "搜索", exact: true }).click();
  await results.getByRole("link", { name: `${replacement} 18`, exact: true }).waitFor();
  assert.equal(await showing.count(), 0);
  assert.equal(await results.evaluate(node => node.scrollTop), 0);
  assert.ok(await results.evaluate(node => node === document.activeElement));
  await dialog.getByRole("button", { name: "清除搜索词" }).click();
  assert.ok(await input.evaluate(node => node === document.activeElement));
  await results.getByText("可搜标题、作者或正文").waitFor();
  assert.equal(await results.getByRole("link").count(), 0);

  await dialog.getByRole("button", { name: "取消搜索", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  // Native dialog close events run after the open attribute disappears.
  await page.waitForFunction(() => document.activeElement === document.querySelector(".search-trigger"));
  await toolbarSearch.click();
  assert.ok(await input.evaluate(node => node === document.activeElement));
  assert.equal(await input.inputValue(), "");
  await input.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.evaluate(() => history.forward());
  await page.waitForURL(articleUrl);
  await page.goBack();
  await page.waitForURL(readerUrl);
  await toolbarSearch.waitFor();
  assert.equal(await dialog.count(), 0);
});

test("related search uses the article keyword and clears results when the keyword is removed", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const item = { ...article.item, author: "作者" };
  const page = await openReader(t, { ...article, item });
  const requests: string[] = [];
  await page.route("https://reader.test/api/read/search?**", route => {
    const query = new URL(route.request().url()).searchParams.get("q") || "";
    requests.push(query);
    return route.fulfill({ json: { query, items: [item, { ...item, code: "abc124", title: query === item.author ? "作者的另一篇" : "新结果" }], hasMore: false, nextCursor: null } });
  });
  await page.goto("https://reader.test/r/abc123");
  await page.getByRole("button", { name: "相关文章" }).click();
  const dialog = page.getByRole("dialog", { name: "相关文章" });
  const input = dialog.getByRole("searchbox", { name: "相关文章关键词" });
  await dialog.getByRole("link", { name: /作者的另一篇/ }).waitFor();
  assert.equal(await input.inputValue(), item.author);
  assert.ok(await dialog.getByRole("button", { name: "关闭", exact: true }).evaluate(node => node === document.activeElement));
  const field = await input.boundingBox();
  const result = await dialog.getByRole("region", { name: "搜索结果" }).boundingBox();
  assert.ok(field && result && field.y >= result.y + result.height);
  assert.ok(await dialog.getByRole("button", { name: "清除搜索词" }).isVisible());
  assert.equal(await dialog.getByText(item.title, { exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "清除搜索词" }).click();
  assert.ok(await input.evaluate(node => node === document.activeElement));
  await dialog.getByText("按回车或点「搜索」").waitFor();
  assert.equal(await dialog.getByRole("link").count(), 0);
  await input.fill("其他关键词");
  await dialog.getByRole("button", { name: "搜索", exact: true }).click();
  await dialog.getByRole("link", { name: /新结果/ }).waitFor();
  assert.ok(await dialog.getByRole("region", { name: "搜索结果" }).evaluate(node => node === document.activeElement));
  assert.equal(await dialog.getByRole("listitem").count(), 1);
  assert.equal(await dialog.getByText(item.title, { exact: true }).count(), 0);
  assert.deepEqual(requests, [item.author, "其他关键词"]);
});

test("narrow reader navigation stays usable and reports local progress on return", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, original: article.body, originalTitle: "Original", originalLang: "en" });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: false } }));
  await page.goto("https://reader.test/reader");
  const link = page.locator(".read-list .item-link");
  await link.waitFor();
  await page.getByRole("link", { name: "登录" }).waitFor();
  const checkControls = async (selector: string, count: number) => {
    const controls = await page.locator(selector).evaluateAll(nodes =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect();
        // The dock translates in by fractional pixels, so measure its untransformed hit area.
        return node.clientWidth >= 44 && node.clientHeight >= 44 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && node.scrollWidth <= node.clientWidth + 1;
      }),
    );
    assert.deepEqual(controls, Array(count).fill(true));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await checkControls(".read-bar a, .search-trigger, .categories a", 6);
  const categories = page.getByRole("navigation", { name: "阅读分类" });
  assert.equal(await page.getByRole("link", { name: "划线", exact: true }).count(), 0);
  for (const name of ["全部", "书刊", "收藏"]) {
    const tab = categories.getByRole("link", { name, exact: true });
    assert.ok(await tab.locator("svg").isVisible(), name);
    assert.equal(await tab.innerText(), name);
  }
  assert.equal(await page.locator(".item-progress").count(), 0);
  await link.click();
  await page.locator(".article-dock").waitFor();
  await checkControls(".article-dock button", 5);
  await page.getByRole("button", { name: "阅读模式" }).click();
  await page.getByRole("button", { name: "原文", exact: true }).click();
  await page.getByRole("heading", { name: "Original" }).waitFor();
  const dock = page.getByRole("navigation", { name: "文章导航" });
  assert.equal(await dock.innerText(), "");
  assert.equal(await dock.locator("button > svg").count(), 5);
  await dock.getByRole("button", { name: "阅读模式" }).click();
  await page.getByRole("button", { name: "原文", pressed: true, exact: true }).waitFor();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  const progress = page.getByRole("progressbar", { name: "阅读进度" });
  assert.equal(await progress.getAttribute("aria-valuenow"), "0");
  assert.equal(await progress.evaluate(node => getComputedStyle(node).opacity), "0");
  await page.mouse.move(150, 280);
  await page.mouse.wheel(0, 480);
  await page.locator(".progress:not([data-start])").waitFor();
  assert.equal(await progress.innerText(), "");
  assert.ok(Number(await progress.getAttribute("aria-valuenow")) > 0);
  assert.deepEqual(await edges(progress.locator(".progress-track")), await edges(progress));
  await page.locator(".article-dock").waitFor({ state: "hidden" });
  await page.goBack();
  await link.waitFor();
  await page.locator(".item-progress").waitFor();
  assert.match(await link.innerText(), /已读 [1-9]\d?%/);
  await link.click();
  await page.waitForFunction(() => Math.abs((document.querySelector(".reader-scroll")?.scrollTop || 0) - 480) < 2);
});

test("settings own highlights, preserve deep links and return to the previous list", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, actions: { ...article.actions!, highlights: [{ ...mark, start: 0, end: 4 }] } });
  const data = { kind: "highlights", items: [{ ...mark, article: article.item, code: article.item.code, located: true }], hasMore: false, available: true };
  await page.route("https://reader.test/api/read?tab=highlights**", route => route.fulfill({ json: data }));
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  await page.goto("https://reader.test/reader?tab=likes");
  await link("账户").click();
  await link("划线").click();
  await page.waitForURL("https://reader.test/settings?view=highlights");
  await page.locator(".list-quote").click();
  await page.waitForURL(url => url.hash === "#hl-" + mark.id);
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await page.locator(".list-quote").waitFor();
  await link("返回设置").click();
  await link("首页").click();
  await page.waitForURL("https://reader.test/reader?tab=likes");
  await page.goto("https://reader.test/reader?tab=highlights&page=2");
  await page.waitForURL("https://reader.test/settings?view=highlights&page=2");
  await page.locator(".list-quote").waitFor();
  assert.equal(await page.locator(".categories").count(), 0);
  await link("返回设置").click();
  await page.waitForURL("https://reader.test/settings");
});

for (const device of ["iPhone", "Kindle Silk/80.0"]) {
  test(`guest selection uses only browser behavior on ${device}`, { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
    const page = await openReader(t, { ...article, actions: { ...article.actions!, highlights: [{ ...mark, start: 0, end: 4 }] } }, true, device);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: false } }));
    await page.goto(device === "iPhone" ? "https://reader.test/r/abc123" : "https://reader.test/e-reader/r/abc123");
    const paragraph = page.locator("#body-body [data-paragraph]");
    await paragraph.waitFor();
    assert.equal(await paragraph.getAttribute("tabindex"), null);
    assert.notEqual(await paragraph.evaluate(node => getComputedStyle(node).userSelect), "none");
    assert.equal(await page.locator("[data-hold]").count(), 0);
    const saved = paragraph.locator("mark").first();
    await saved.click({ delay: 800 });
    assert.equal(await page.locator("dialog[open], [role=toolbar]").count(), 0);
    await saved.selectText();
    await page.waitForFunction(() => !window.getSelection()?.isCollapsed);
    assert.equal(await page.evaluate(() => String(window.getSelection())), quote.slice(0, 4));
    assert.equal(await page.locator("dialog[open], [role=toolbar]").count(), 0);
  });
}

test("mark actions have separate touch targets and require confirmation before deletion", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, actions: { ...article.actions!, highlights: [{ ...mark, start: 0, end: 4 }] } }, true);
  await page.setViewportSize({ width: 320, height: 568 });
  let writes = 0;
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/read/highlight/abc123")) writes++;
  });
  await page.goto("https://reader.test/r/abc123");
  await page.locator("#body-body mark").first().tap();
  const tools = page.getByRole("toolbar", { name: "划线操作" });
  await tools.waitFor();
  assert.deepEqual(await tools.getByRole("button").evaluateAll(nodes => nodes.map(node => node.clientWidth >= 54 && node.clientHeight >= 44)), [true, true, true, true]);
  const location = await tools.boundingBox();
  const anchor = await page.locator("#body-body mark").first().boundingBox();
  assert.ok(location && anchor && location.y > anchor.y + anchor.height && location.y < anchor.y + anchor.height + 24);
  assert.ok(location.x >= 8 && location.x + location.width <= 312);
  assert.equal(await tools.locator("#word-disclosure").isVisible(), false);
  assert.ok(location.height <= 64, "the toolbar should fit a single row of actions");
  await page.locator(".article-dock").waitFor();
  const remove = tools.getByRole("button", { name: "移除划线", exact: true });
  assert.deepEqual(await tools.getByRole("button").allTextContents(), ["解释", "生词", "复制", "移除划线"]);
  assert.equal(await tools.locator("button svg:visible").count(), 4);
  await tools.getByRole("button", { name: "复制", exact: true }).tap();
  const copied = page.getByText("已复制", { exact: true });
  await copied.waitFor();
  await page.locator("#body-body mark").first().tap();
  const initial = await remove.boundingBox();
  await remove.tap();
  assert.equal(await copied.isVisible(), false);
  const confirm = await tools.boundingBox();
  assert.equal(await tools.getByRole("button").count(), 1);
  assert.ok(confirm && initial && confirm.x >= location.x && confirm.y === location.y && confirm.height >= 44 && confirm.x + confirm.width <= initial.x);
  await page.touchscreen.tap(initial.x + initial.width / 2, initial.y + initial.height / 2);
  await tools.waitFor({ state: "hidden" });
  await page.locator("#body-body mark").first().tap();
  await remove.press("Enter");
  assert.ok(await tools.getByRole("button", { name: "确认移除划线", exact: true }).evaluate(node => node === document.activeElement));
  await page.keyboard.press("Escape");
  await tools.waitFor({ state: "hidden" });
  await page.locator("#body-body mark").first().tap();
  await remove.tap();
  await tools.getByRole("button", { name: "确认移除划线", exact: true }).waitFor();
  assert.equal(writes, 0);
  const post = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/read/highlight/abc123"));
  await tools.getByRole("button", { name: "确认移除划线", exact: true }).tap();
  assert.equal(new URLSearchParams((await post).postData()!).get("action"), "delete");
  assert.equal(writes, 1);
});

test("sheets close from the bottom or by dragging, with short drags cancelled", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, { ...article, original: article.body, originalTitle: "Original", originalLang: "en" }, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://reader.test/r/abc123");
  const input = await page.context().newCDPSession(page);
  const sheet = page.getByRole("dialog");
  const dock = await page.locator(".article-dock").boundingBox();
  await page.getByRole("button", { name: "阅读模式", exact: true }).tap();
  const mode = await sheet.boundingBox();
  assert.ok(dock && mode && mode.y + mode.height < dock.y && mode.x > 0 && mode.x + mode.width < 320);
  await sheet.getByRole("button", { name: "关闭" }).tap();
  await sheet.waitFor({ state: "hidden" });
  for (const name of ["分享", "相关文章"]) {
    const trigger = page.getByRole("button", { name, exact: true });
    await trigger.tap();
    const grip = sheet.locator(".article-sheet-grip");
    await grip.waitFor();
    await sheet.evaluate(async node => {
      await Promise.all(node.getAnimations().map(animation => animation.finished));
    });
    const close = await sheet.getByRole("button", { name: "关闭", exact: true }).boundingBox();
    assert.ok(close && close.height >= 44 && close.y > 480 && close.y + close.height <= 568);
    for (const distance of [28, 92]) {
      const box = await grip.boundingBox();
      assert.ok(box);
      const y = box.y + box.height / 2;
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 150, y }] });
      for (const offset of [14, distance]) await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 150, y: y + offset }] });
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      if (distance === 28) assert.ok(await sheet.isVisible());
    }
    await sheet.waitFor({ state: "hidden" });
    await page.waitForFunction(node => node === document.activeElement, await trigger.elementHandle());
  }
});

test("desktop hover cues the article title without painting a row or shifting the list", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.goto("https://reader.test/reader");
  const link = page.locator(".read-list .item-link");
  await link.waitFor();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    const title = link.locator(".item-title");
    const before = await link.boundingBox();
    assert.equal(await title.evaluate(node => getComputedStyle(node).borderBottomWidth), "0px");
    await link.hover();
    assert.equal(await title.evaluate(node => getComputedStyle(node).borderBottomWidth), "1px");
    assert.equal(await link.evaluate(node => getComputedStyle(node, "::before").content), "none");
    assert.equal(await link.evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
    assert.deepEqual(await link.boundingBox(), before);
  }
});

test("settings keep quotes private and signed-in readers can manage unlocated quotes", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  const items = [
    { ...mark, article: article.item, code: article.item.code, located: false },
    { ...mark, id: mark.id.slice(0, -1) + "d", article: article.item, code: article.item.code, located: true, quote: "第二条" },
  ];
  await page.route("https://reader.test/api/read?tab=highlights", route => route.fulfill({ json: { kind: "highlights", items, hasMore: false, available: true } }));
  for (const authenticated of [true, false]) {
    await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated } }));
    await page.goto("https://reader.test/settings");
    await page.getByText(authenticated ? "已登录" : "访客", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.equal(await page.getByText(mark.quote).count(), 0);
    if (!authenticated) {
      assert.equal(await page.locator(".settings-library,.settings-api").count(), 0);
      await page.goto("https://reader.test/settings?view=highlights");
      await page.getByText("登录后查看划线").waitFor();
      assert.equal(await page.locator(".list-quote").count(), 0);
      continue;
    }
    await page.getByRole("link", { name: "划线", exact: true }).click();
    await page.locator(".list-quote").first().waitFor();
    assert.equal(await page.locator(".highlight-source h2").count(), 1);
    assert.equal(await page.locator(".list-quote").count(), 2);
    const manage = page.getByRole("button", { name: /旧摘录/ });
    const remove = page.getByRole("button", { name: "移除划线", exact: true });
    assert.equal(await remove.count(), 0);
    await manage.click();
    await remove.waitFor();
    await page.getByRole("link", { name: "重新定位" }).waitFor();
    await manage.click();
    assert.equal(await remove.count(), 0);
  }
});

test("long excerpts scroll inside the delete dialog while the actions remain visible", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  const items = [{ ...mark, quote, article: article.item, code: article.item.code, located: false }];
  await page.route("https://reader.test/api/read?tab=highlights**", route => route.fulfill({ json: { kind: "highlights", items, hasMore: false, available: true } }));
  await page.goto("https://reader.test/settings?view=highlights");
  await page.locator(".quote-row").click();
  await page.getByRole("button", { name: "移除划线", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "移除划线" });
  const excerpt = dialog.locator(".highlight-delete-quote");
  const confirm = dialog.getByRole("button", { name: "确认移除划线" });
  for (const [width, height] of [
    [320, 568],
    [568, 180],
  ] as const) {
    await page.setViewportSize({ width, height });
    const initial = await confirm.boundingBox();
    assert.ok(initial && initial.y + initial.height <= height);
    assert.ok(
      await excerpt.evaluate(node => {
        node.scrollTop = node.scrollHeight;
        return getComputedStyle(node).overflowY === "auto" && node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
      }),
    );
    assert.deepEqual(await confirm.boundingBox(), initial);
    assert.ok(await dialog.evaluate(node => node.scrollHeight <= node.clientHeight));
  }
  await dialog.getByRole("button", { name: "取消" }).click();
  await dialog.waitFor({ state: "hidden" });
});

test("failed progress sync stays visible without changing the article layout", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 320, height: 568 });
  let fail = true;
  await page.route("https://reader.test/api/progress/abc123", route => (route.request().method() === "POST" && fail ? route.fulfill({ status: 503 }) : route.fulfill({ json: { progress: 0 } })));
  await page.goto("https://reader.test/r/abc123");
  const main = page.locator(".reader-scroll");
  await main.waitFor();
  const height = await main.evaluate(node => node.scrollHeight);
  const track = page.getByRole("progressbar");
  const before = await edges(track);
  await main.evaluate(node => (node.scrollTop = 450));
  const warning = page.getByText("阅读进度暂未同步");
  await warning.waitFor();
  assert.deepEqual(await edges(track), before);
  assert.ok(await warning.evaluate(node => node.getBoundingClientRect().top >= 0 && node.getBoundingClientRect().bottom < 60));
  assert.equal(await main.evaluate(node => node.scrollHeight), height);
  fail = false;
  await main.evaluate(node => (node.scrollTop = 680));
  await warning.waitFor({ state: "hidden" });
});

test("native drag saves the exact phrase and opens its contexts before returning to the reader", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const quote = "She turned down the offer.";
  const page = await openReader(t, { ...article, lang: "en", body: [{ quote, parts: [{ text: quote }], start: 0, end: canonicalText(quote).length }] });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  let saved = false,
    signedIn = true;
  const requests: string[] = [];
  await page.route("https://reader.test/api/session", route => route.fulfill({ json: { authenticated: signedIn } }));
  await page.route("https://reader.test/api/wordbook", route => {
    const context = { id: "c", word: "turned down", text: quote, offset: 4, title: "Story", before: "It was late.", after: "They left.", shareUrl: "https://reader.test/s/abc123" };
    const items = saved ? [{ id: "a", code: "abc123", lang: "en", word: context.word, head: context.word, text: quote, contexts: [context, { ...context, id: "b", title: "Earlier", text: "She turned down the music." }] }] : [];
    return route.fulfill({ json: { items, nextCursor: null } });
  });
  await page.route("https://reader.test/read/highlight/abc123", async route => {
    if (route.request().method() === "GET") return route.fallback();
    const body = new URLSearchParams(route.request().postData()!);
    requests.push(body.get("action")!);
    if (body.get("action") === "delete-word") {
      saved = false;
      return route.fulfill({ json: { deleted: true } });
    }
    assert.deepEqual(JSON.parse(body.get("ranges")!), [{ start: 3, end: 13, quote: "turned down" }]);
    assert.equal(body.has("provider"), false);
    saved = true;
    return route.fulfill({ json: { added: 1, wordIds: ["a"] } });
  });
  await page.goto("https://reader.test/r/abc123");
  async function capture() {
    const paragraph = page.locator("#body-body [data-paragraph][tabindex]");
    const { left, right, y } = await paragraph.evaluate(node => {
      const range = document.createRange();
      range.setStart(node.firstChild!, 4);
      range.setEnd(node.firstChild!, 15);
      const rect = range.getBoundingClientRect();
      return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
    });
    await page.mouse.move(left + 1, y);
    await page.mouse.down();
    await page.mouse.move(right + 1, y, { steps: 10 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => String(window.getSelection())), "turned down");
    await page.getByRole("toolbar", { name: "选中文字操作" }).getByRole("button", { name: "生词" }).click();
  }
  await capture();
  const book = page.getByRole("dialog", { name: "生词本" });
  await book.getByText("They left.").first().waitFor();
  assert.doesNotMatch(await book.innerText(), /公开/);
  assert.ok(await book.getByText("本次新增 1 处语境，共 2 处").isVisible());
  assert.deepEqual(await book.locator("blockquote strong").allTextContents(), ["turned down", "turned down"]);
  assert.equal(await book.getByRole("link", { name: "Story" }).getAttribute("href"), "https://reader.test/s/abc123");
  await button("关闭生词本").click();
  signedIn = false;
  await page.goto("https://reader.test/settings");
  await page.getByText("访客", { exact: true }).waitFor();
  assert.equal(await button("生词本").count(), 0);
  signedIn = true;
  await page.reload();
  await button("生词本").click();
  await book.getByText("1 个词").waitFor();
  const search = book.getByRole("searchbox");
  await search.fill("nothing");
  await book.getByText("没有找到匹配的词。").waitFor();
  await search.fill("Earlier");
  await book.getByText("1 个词").waitFor();
  assert.deepEqual(await book.getByRole("link").allTextContents(), ["Earlier", "Story"]);
  await button("仅看生词").click();
  assert.ok(await book.getByText("Earlier", { exact: true }).isVisible());
  await button("显示原句").click();
  await button("从生词本移除 turned down").click();
  assert.ok(await book.getByText("移除「turned down」的全部 2 处语境？").isVisible());
  await button("取消").click();
  assert.ok(saved);
  await button("从生词本移除 turned down").click();
  await button("确认移除").click();
  await book.getByText("0 个词").waitFor();
  assert.deepEqual(requests, ["save-word", "delete-word"]);
});

test("wordbook searches unloaded words, then filters complete pages and reveals one context at a time", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 320, height: 568 });
  const first = { id: "a", head: "turn down", lang: "en", word: "turned down", reading: "/tɝnd daʊn/", headReading: "/tɝn daʊn/", text: "She turned down the offer.", meaning: "她拒绝了提议。", gloss: "回绝", pos: "短语动词" };
  const second = { id: "b", head: "降りる", lang: "ja", word: "降りた", reading: "おりた", headReading: "おりる", text: "電車を降りた。", meaning: "下了电车。", gloss: "下车", pos: "动词" };
  const requests: string[] = [];
  await page.route("https://reader.test/api/wordbook", route => {
    const params = new URLSearchParams(route.request().postData() || "");
    const query = params.get("q");
    const next = params.get("cursor");
    requests.push(query || next || "first");
    const last = query === "電車" || next === "more";
    return route.fulfill({ json: { items: [last ? second : first].map(w => ({ ...w, contexts: [{ ...w, offset: w.text.indexOf(w.word) }] })), hasMore: !last, nextCursor: last ? null : "more" } });
  });
  await page.goto("https://reader.test/settings");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("生词本").tap();
  const book = page.getByRole("dialog", { name: "生词本" });
  const search = book.getByRole("searchbox");
  await button("加载更多").waitFor();
  let finish!: () => void;
  const pending = new Promise<void>(resolve => {
    finish = resolve;
  });
  await page.route(
    "https://reader.test/api/wordbook",
    async route => {
      await pending;
      return route.fallback();
    },
    { times: 1 },
  );
  await search.fill("電車");
  const loading = await book.locator(".wordbook-empty .reader-spinner").boundingBox();
  const field = await search.boundingBox();
  finish();
  assert.ok(loading && field && loading.y > field.y + field.height, "Show the lookup status where the results will appear");
  await book.getByText(second.meaning).waitFor();
  await search.clear();
  await button("加载更多").tap();
  await book.getByText("2 个词").waitFor();
  assert.ok(requests.includes("電車") && requests.includes("more"));
  const count = requests.length;
  await button("仅看生词").tap();
  assert.equal(await book.locator("blockquote").count(), 0);
  assert.doesNotMatch(await book.innerText(), /下车|回绝/);
  const reveal = book.getByRole("button", { name: /^降りる/ });
  await reveal.tap();
  assert.equal(await book.locator("blockquote strong").textContent(), "降りた");
  assert.equal(await reveal.getAttribute("aria-expanded"), "true");
  assert.equal(await reveal.evaluate(node => getComputedStyle(node, "::after").content), "none");
  await reveal.press("Enter");
  assert.equal(await reveal.getAttribute("aria-expanded"), "false");
  assert.equal(await reveal.evaluate(node => getComputedStyle(node, "::after").borderBottomWidth), "2px");
  await button("显示原句").tap();
  for (const [needle, head] of [
    ["TURNED", first.head],
    ["おりる", second.head],
    ["回绝", first.head],
    ["电车", second.head],
  ]) {
    await search.fill(needle);
    assert.equal(await book.locator("li").count(), 1);
    await book.getByText(head, { exact: true }).waitFor();
  }
  assert.equal(requests.length, count);
  assert.ok(await book.evaluate(node => node.scrollWidth <= node.clientWidth));
});

test("settings issue scoped URLs on demand and keep credentials out of navigation", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 320, height: 568 });
  const methods: string[] = [];
  for (const prefix of ["", "/e-reader"]) {
    methods.length = 0;
    const links = holdResponse();
    await page.route(
      "**/api/collection-links",
      async route => {
        methods.push(route.request().method());
        await links.pending;
        return route.fulfill({ json: { links: testLinks } });
      },
      { times: 1 },
    );
    await page.goto("https://reader.test" + prefix + "/settings");
    const section = page.locator(".settings-api");
    const toggle = section.getByRole("button", { name: "只读链接" });
    await toggle.waitFor();
    assert.deepEqual(methods, []);
    await toggle.tap();
    const progress = section.locator(".reader-spinner");
    await progress.waitFor();
    links.release();
    await section.getByText("复制链接").first().waitFor();
    assert.equal(await progress.count(), 0);
    assert.deepEqual(methods, ["POST"]);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            Object.assign(window, { copied: text });
          },
        },
      }),
    );
    for (const [label, scope] of [
      ["生词本", "wordbook"],
      ["划线", "highlights"],
      ["收藏", "favorites"],
    ]) {
      const button = section.getByRole("button", { name: "复制" + label + "接口地址" });
      await button.tap();
      await button.getByText("已复制").waitFor();
      assert.equal(await page.evaluate(() => Reflect.get(window, "copied")), testLinks[scope]);
      assert.equal(await section.getByText("已复制").count(), 1);
      assert.doesNotMatch(await page.content(), /\?key=|href="\/api\/(?:collections|public)\//);
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
      document.execCommand = () => false;
    });
    await section.getByRole("button", { name: "复制划线接口地址" }).tap();
    assert.equal(await section.getByRole("textbox").inputValue(), testLinks.highlights);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await toggle.tap();
    assert.equal(await section.getByRole("textbox").count(), 0);
  }
});

test("link issuance can retry and reauthenticate in the current edition", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  let code = 503;
  await page.route("**/api/collection-links", route => route.fulfill({ status: code, json: { error: "unavailable" } }));
  await page.goto("https://reader.test/e-reader/settings");
  await page.getByRole("button", { name: "只读链接" }).click();
  await page.getByRole("alert").waitFor();
  code = 401;
  await page.getByRole("button", { name: "重试" }).click();
  assert.equal(await page.getByRole("link", { name: "重新登录" }).getAttribute("href"), "/e-reader/auth?next=%2Fe-reader%2Fsettings");
});

test("closing the wordbook while saving keeps a late failure out of the next selection", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article, true);
  await page.setViewportSize({ width: 320, height: 568 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  let finish!: () => void;
  const pending = new Promise<void>(resolve => {
    finish = resolve;
  });
  await page.route("https://reader.test/read/highlight/abc123", async route => {
    if (route.request().method() === "GET") return route.fallback();
    const body = new URLSearchParams(route.request().postData()!);
    assert.equal(body.get("action"), "save-word");
    await pending;
    await route.fulfill({ status: 503, json: { error: "迟到的保存错误" } });
  });
  await page.goto("https://reader.test/e-reader/r/abc123");
  await page.locator("#body-body [data-paragraph]").first().press("Enter");
  const posted = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/read/highlight/abc123"));
  await button("生词").tap();
  const request = await posted;
  await page.locator(".wordbook-title .reader-spinner").waitFor();
  assert.ok(await page.getByText("关闭后仍会继续收录。").isVisible());
  await button("关闭生词本").tap();
  const zen = page.getByRole("dialog", { name: "专注摘录" });
  await zen.waitFor();
  finish();
  await (await request.response())!.finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.getByText("迟到的保存错误").count(), 0);
  assert.equal(await page.getByRole("dialog").count(), 1);
  assert.ok(await zen.isVisible());
  assert.ok(await button("生词").isEnabled());
});

test("collection controls never paint a rectangular highlight on hover or tap", { skip: !process.env.REQUIRE_DIST_CLIENT }, async t => {
  const page = await openReader(t, article);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("https://reader.test/settings");
  const section = page.locator(".settings-api");
  const header = section.getByRole("button", { name: "只读链接" });
  await header.click();
  for (const row of [header, section.getByRole("button", { name: "复制收藏接口地址" })]) {
    await row.hover();
    const colors = await row.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).getPropertyValue("-webkit-tap-highlight-color")]);
    assert.deepEqual(colors, ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
  }
});
