import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { pinFormScript } from "../src/server/pin-form.ts";
import worker from "../src/index.ts";
import { excerptFromPage } from "../src/server/content.ts";
import { shareCode } from "../src/server/share-code.ts";

const origin = "https://example.com";
const code = shareCode(42);
const url = `${origin}/read/favorite/${code}?tab=weekly&page=2`;
const pageId = "408e75a1-639c-8152-ab6f-f35a59ab2d27";
const csrfName = "__Host-read-csrf";
const sessionName = "__Host-read-session";

const notion = { NOTION_TOKEN: "test-token", NOTION_EXCERPTS_DATA_SOURCE_ID: "source" };

function configuration() {
  let attempts = 0;
  return {
    FAVORITE_PIN: "012345",
    FAVORITE_SESSION_SECRET: "1234567890abcdef1234567890abcdef1234567890abcdef",
    FAVORITE_LOGIN_LIMIT: { getByName: () => ({ attempt: async () => ++attempts <= 5 }) },
  };
}

async function open(env: ReturnType<typeof configuration>, session = "") {
  const response = await worker.fetch(new Request(url, { headers: session ? { Cookie: session } : {} }), env);
  const html = await response.text();
  const csrf = response.headers.get("set-cookie")!.split(";")[0]!;
  const token = html.match(/name="csrf" value="([a-f0-9]+)"/)?.[1];
  assert.ok(token);
  const nonce = html.match(/<script nonce="([a-f0-9]+)">/)?.[1];
  if (html.includes('id="pin"')) {
    assert.ok(nonce);
    assert.notEqual(nonce, token);
  }
  return { response, html, csrf, token, nonce };
}

function submit(csrf: string, token: string, pin?: string, session = "", requestOrigin = origin) {
  const data = new URLSearchParams({ csrf: token });
  if (pin !== undefined) data.set("pin", pin);
  return new Request(url, {
    method: "POST",
    headers: { Origin: requestOrigin, Cookie: [csrf, session].filter(Boolean).join("; "), "Content-Type": "application/x-www-form-urlencoded" },
    body: data,
  });
}

test("highlight and add-later URLs never serve or submit a favorite form, even with a session", async () => {
  const env = { ...configuration(), HIGHLIGHTS_DB: {} as D1Database };
  const page = await open(env);
  const verify = await worker.fetch(
    new Request(`${origin}/read/highlight/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: page.csrf, Accept: "application/json" },
      body: new URLSearchParams({ csrf: page.token, pin: env.FAVORITE_PIN, action: "verify" }),
    }),
    env,
  );
  assert.equal(verify.status, 200);
  const session = verify.headers.get("set-cookie")!.split(";")[0]!;
  for (const endpoint of ["highlight", "add-later"]) {
    const path = `${origin}/read/${endpoint}/${code}?tab=weekly&page=2&favorite=0`;
    const bare = await worker.fetch(new Request(`${origin}/read/${endpoint}/${code}`), env);
    assert.equal(bare.headers.get("location"), `/r/${code}`);
    for (const authenticated of [false, true]) {
      const cookie = authenticated ? `${page.csrf}; ${session}` : page.csrf;
      const headers = { Cookie: cookie, Accept: "text/html" };
      const get = await worker.fetch(new Request(path, { headers }), env);
      assert.equal(get.status, 303);
      assert.equal(get.headers.get("location"), `/r/${code}?tab=reading&page=2`);
      assert.equal(get.headers.get("cache-control"), "no-store");
      assert.equal(get.headers.get("set-cookie"), null);
      assert.doesNotMatch(await get.text(), /<form|<script|\/read\/favorite/);
      const post = await worker.fetch(new Request(path, { method: "POST", headers: { ...headers, Origin: origin }, body: new URLSearchParams({ csrf: authenticated ? "" : page.token, pin: "999999" }) }), env);
      assert.equal(post.status, authenticated ? 403 : 401);
      assert.match(post.headers.get("content-type")!, /application\/json/);
      assert.doesNotMatch(await post.text(), /<form|<script|\/read\/favorite/);
      const api = await worker.fetch(new Request(path, { headers: { Cookie: cookie, Accept: "application/json" } }), env);
      assert.deepEqual(await api.json(), { authenticated, csrf: page.token });
    }
  }
});

test("adding to later reading looks up the article and writes only to Instapaper", async t => {
  const env = { ...configuration(), ...notion, INSTAPAPER_CONSUMER_ID: "test", INSTAPAPER_CONSUMER_SECRET: "test", INSTAPAPER_OAUTH_TOKEN: "test", INSTAPAPER_OAUTH_TOKEN_SECRET: "test" };
  const page = await open(configuration());
  const oldFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push(`${init?.method} ${input}`);
    if (String(input).endsWith("/data_sources/source/query")) {
      return Response.json({ results: [{ id: pageId, url: `https://www.notion.so/${pageId}`, properties: { ID: { type: "unique_id", unique_id: { number: 42 } }, 正文翻译: { type: "rich_text", rich_text: [{ plain_text: "正文" }] } } }] });
    }
    return Response.json({});
  };
  t.after(() => {
    globalThis.fetch = oldFetch;
  });
  const result = await worker.fetch(
    new Request(`${origin}/read/add-later/${code}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: page.csrf, Accept: "application/json" },
      body: new URLSearchParams({ csrf: page.token, pin: env.FAVORITE_PIN }),
    }),
    env,
  );
  assert.equal(result.status, 200);
  assert.equal(((await result.json()) as { added: boolean }).added, true);
  assert.deepEqual(calls, ["POST https://api.notion.com/v1/data_sources/source/query", "POST https://www.instapaper.com/api/1/bookmarks/add"]);
});

test("favorites require a valid PIN and CSRF token, then reuse a secure session", async t => {
  const env = { ...configuration(), ...notion };
  const oldFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    if (String(input).endsWith("/data_sources/source/query")) {
      return Response.json({
        results: [
          {
            id: pageId,
            url: `https://www.notion.so/${pageId}`,
            properties: {
              ID: { type: "unique_id", unique_id: { number: 42 } },
              标题: { type: "title", title: [{ plain_text: "雾中<山林>" }] },
              出处: { type: "rich_text", rich_text: [{ plain_text: "A & B" }] },
              正文翻译: { type: "rich_text", rich_text: [{ plain_text: "隐藏的文章正文" }] },
            },
          },
        ],
      });
    }
    if (String(input).endsWith(`/pages/${pageId}`)) return Response.json({ id: pageId });
    throw new Error("unexpected Notion request");
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = oldFetch;
  });

  const page = await open(env);
  assert.equal(page.response.headers.get("Cache-Control"), "no-store");
  assert.equal(page.response.headers.get("Referrer-Policy"), "same-origin");
  assert.match(page.csrf, new RegExp(`^${csrfName}=`));
  assert.match(page.html, /type="password" inputmode="numeric" autocomplete="current-password"/);
  assert.match(page.html, /input#pin\{box-sizing:border-box;display:block;[^}]*width:100%/);
  assert.doesNotMatch(page.html, /<h1>收藏<\/h1>|form\.submit\(|<noscript>/);
  assert.match(page.html, /<button type="submit"[^>]*>确认收藏<\/button>/);
  const slots = page.html.match(/<div class="pin-slots" aria-hidden="true">([\s\S]*?)<\/div>/)?.[1];
  assert.equal((slots?.match(/<span/g) || []).length, 6);
  assert.match(page.html, /雾中 &lt;山林&gt;/);
  assert.match(page.html, /A &amp; B/);
  assert.doesNotMatch(page.html, /隐藏的文章正文/);
  const back = `href="/r/${code}?tab=reading&amp;page=2">返回文章</a>`;
  assert.ok(page.html.includes(back));
  const lookup = "https://api.notion.com/v1/data_sources/source/query";
  assert.deepEqual(
    calls.map(call => call.url),
    [lookup],
  );
  assert.match(page.response.headers.get("Content-Security-Policy") || "", new RegExp(`script-src 'nonce-${page.nonce}'`));
  assert.match(page.html, /tab=reading&amp;page=2/);
  assert.equal((await worker.fetch(submit(page.csrf, page.token, "012345", "", "https://evil.example"), env)).status, 403);
  assert.equal((await worker.fetch(submit(page.csrf, "0".repeat(64), "012345"), env)).status, 403);
  const wrong = await worker.fetch(submit(page.csrf, page.token, "999999"), env);
  assert.equal(wrong.status, 401);
  const wrongHtml = await wrong.text();
  const wrongNonce = wrongHtml.match(/<script nonce="([a-f0-9]+)">/)?.[1];
  assert.ok(wrongNonce);
  assert.notEqual(wrongNonce, page.nonce);
  assert.notEqual(wrongNonce, page.token);
  assert.match(wrong.headers.get("Content-Security-Policy") || "", new RegExp(`script-src 'nonce-${wrongNonce}'`));
  assert.match(wrongHtml, /密码不正确/);
  assert.ok(wrongHtml.includes(back));
  assert.equal(calls.length, 1);

  const success = await worker.fetch(submit(page.csrf, page.token, "012345"), env);
  assert.equal(success.status, 200);
  const successHtml = await success.text();
  assert.match(successHtml, /已收藏/);
  assert.ok(successHtml.includes(`href="/r/${code}?tab=reading&amp;page=2"`));
  assert.equal(calls.length, 3);
  assert.equal(calls[2]?.init?.method, "PATCH");
  assert.deepEqual(JSON.parse(String(calls[2]?.init?.body)), { properties: { 已收藏: { checkbox: true } } });
  const sessionHeader = success.headers.get("set-cookie")!;
  assert.match(sessionHeader, /Secure; HttpOnly; SameSite=Strict/);
  const session = sessionHeader.split(";")[0]!;
  assert.ok(session.startsWith(`${sessionName}=`));

  const again = await open(env, session);
  assert.match(again.html, /<button type="submit"[^>]*>确认收藏<\/button>/);
  assert.doesNotMatch(again.html, /<script|正在收藏/);
  const remove = await worker.fetch(new Request(url + "&favorite=0", { headers: { Cookie: session } }), env);
  const removeHtml = await remove.text();
  assert.ok(removeHtml.includes(`action="/read/favorite/${code}?tab=reading&amp;page=2&amp;favorite=0"`));
  assert.match(removeHtml, /<button type="submit"[^>]*>确认取消收藏<\/button>/);
  assert.doesNotMatch(removeHtml, /<script|正在取消收藏/);
  assert.match(removeHtml, /雾中 &lt;山林&gt;/);
  assert.match(removeHtml, /A &amp; B/);
  assert.ok(removeHtml.includes(back));
  assert.deepEqual(
    calls.slice(3).map(call => call.url),
    [lookup, lookup],
  );
  assert.equal((await worker.fetch(submit(again.csrf, again.token, undefined, session), env)).status, 200);
  assert.equal(calls.length, 7);
  const rotated = await open({ ...env, FAVORITE_PIN: "654321" }, session);
  assert.match(rotated.html, /请输入 6 位密码/);
  const forged = await open(env, `${sessionName}=9999999999.${"0".repeat(64)}`);
  assert.match(forged.html, /请输入 6 位密码/);
});

test("direct favorites keep a manual confirmation and return link when the title cannot be loaded", async t => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 503 });
  t.after(() => {
    globalThis.fetch = oldFetch;
  });
  const { response, html } = await open({ ...configuration(), ...notion });
  assert.equal(response.status, 200);
  assert.ok(html.includes(`文章 ${code}`));
  assert.match(html, />确认收藏<\/button>/);
  assert.ok(html.includes(`href="/r/${code}?tab=reading&amp;page=2">返回文章</a>`));
});

test("six digits auto-submit login once, but filling a favorite PIN still requires confirmation", async () => {
  const page = await open(configuration());
  const script = page.html.match(/<script nonce="[a-f0-9]+">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const handlers = new Map<string, (event: { isComposing?: boolean }) => void>();
  const activeSlots = Array(6).fill(false);
  const filledSlots = Array(6).fill(false);
  const pin = {
    value: "",
    selectionStart: 0,
    parentElement: { classList: { add() {} } },
    nextElementSibling: {
      children: activeSlots.map((_, index) => ({
        classList: {
          toggle: (name: string, active: boolean) => {
            (name === "active" ? activeSlots : filledSlots)[index] = active;
          },
        },
      })),
    },
    addEventListener: (name: string, handler: (event: { isComposing?: boolean }) => void) => handlers.set(name, handler),
  };
  let submissions = 0;
  const form = {
    submit: () => {
      submissions++;
    },
  };
  runInNewContext(script, { document: { getElementById: (id: string) => (id === "pin" ? pin : form) } });
  pin.value = "01234";
  pin.selectionStart = 5;
  handlers.get("input")?.({});
  assert.equal(activeSlots.indexOf(true), 5);
  assert.deepEqual(filledSlots, [true, true, true, true, true, false]);
  pin.value = "01";
  pin.selectionStart = 2;
  handlers.get("input")?.({});
  assert.deepEqual(filledSlots, [true, true, false, false, false, false]);
  pin.value = "012345";
  handlers.get("input")?.({ isComposing: true });
  assert.equal(submissions, 0);
  handlers.get("compositionend")?.({});
  handlers.get("change")?.({});
  assert.deepEqual(filledSlots, Array(6).fill(true));
  assert.equal(submissions, 0);

  handlers.clear();
  runInNewContext(pinFormScript("auth-form"), { document: { getElementById: (id: string) => (id === "pin" ? pin : form) } });
  handlers.get("input")?.({ isComposing: true });
  assert.equal(submissions, 0);
  handlers.get("compositionend")?.({});
  handlers.get("change")?.({});
  assert.equal(submissions, 1);
});

test("login attempts are limited after repeated failures", async () => {
  const env = configuration();
  const page = await open(env);
  for (let i = 0; i < 5; i++) assert.equal((await worker.fetch(submit(page.csrf, page.token, "999999"), env)).status, 401);
  assert.equal((await worker.fetch(submit(page.csrf, page.token, "012345"), env)).status, 429);
});

test("favorite API verifies PINs, reuses sessions and requires a PIN without a session", async t => {
  const env = { ...configuration(), ...notion };
  const originalFetch = globalThis.fetch;
  let notionCalls = 0;
  const savedValues: boolean[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    notionCalls++;
    if (String(input).endsWith("/data_sources/source/query"))
      return Response.json({
        results: [
          {
            id: pageId,
            url: `https://www.notion.so/${pageId}`,
            properties: { ID: { type: "unique_id", unique_id: { number: 42 } }, 正文翻译: { type: "rich_text", rich_text: [{ plain_text: "正文" }] } },
          },
        ],
      });
    if (String(input).endsWith(`/pages/${pageId}`)) {
      savedValues.push(JSON.parse(String(init?.body)).properties["已收藏"].checkbox);
      return Response.json({ id: pageId });
    }
    throw new Error("unexpected Notion request");
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const get = (session = "") => worker.fetch(new Request(url, { headers: { Accept: "application/json", ...(session ? { Cookie: session } : {}) } }), env);
  const post = (csrf: string, token: string, pin?: string, session = "", favorite?: string) => {
    const request = submit(csrf, token, pin, session);
    request.headers.set("Accept", "application/json");
    if (favorite === undefined) return worker.fetch(request, env);
    const data = new URLSearchParams({ csrf: token, favorite });
    if (pin !== undefined) data.set("pin", pin);
    return worker.fetch(new Request(url, { method: "POST", headers: request.headers, body: data }), env);
  };
  const initial = await get();
  const csrf = initial.headers.get("set-cookie")!.split(";")[0]!;
  const initialData = (await initial.json()) as { authenticated: boolean; csrf: string };
  assert.equal(initialData.authenticated, false);
  assert.equal(initial.headers.get("cache-control"), "no-store");
  const forged = submit(csrf, initialData.csrf, "012345", "", "https://evil.example");
  forged.headers.set("Accept", "application/json");
  assert.equal((await worker.fetch(forged, env)).status, 403);
  assert.equal((await post(csrf, "0".repeat(64), "012345")).status, 403);
  const expired = await post(csrf, initialData.csrf);
  assert.equal(expired.status, 401);
  assert.deepEqual(await expired.json(), { requiresPin: true });
  const wrong = await post(csrf, initialData.csrf, "999999");
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), { error: "密码不正确。", requiresPin: true });
  assert.equal(notionCalls, 0);
  const success = await post(csrf, initialData.csrf, "012345");
  assert.deepEqual(await success.json(), { ok: true, favorite: true });
  const session = success.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal(notionCalls, 2);
  const returning = await get(session);
  const newCsrf = returning.headers.get("set-cookie")!.split(";")[0]!;
  const returningData = (await returning.json()) as { authenticated: boolean; csrf: string };
  assert.equal(returningData.authenticated, true);
  const saved = await post(newCsrf, returningData.csrf, undefined, session, "0");
  assert.deepEqual(await saved.json(), { ok: true, favorite: false });
  assert.deepEqual(savedValues, [true, false]);
  assert.equal(notionCalls, 4);
  const withoutSession = await post(newCsrf, returningData.csrf);
  assert.equal(withoutSession.status, 401);
  assert.deepEqual(await withoutSession.json(), { requiresPin: true });
  assert.equal(notionCalls, 4);
  const removeWithPin = await post(newCsrf, returningData.csrf, "012345", "", "0");
  assert.deepEqual(await removeWithPin.json(), { ok: true, favorite: false });
  assert.deepEqual(savedValues, [true, false, false]);
  assert.equal(notionCalls, 6);
});

test("already favorited Notion pages retain their favorite status", () => {
  const excerpt = excerptFromPage({
    id: pageId,
    url: `https://notion.so/${pageId}`,
    properties: {
      ID: { type: "unique_id", unique_id: { number: 42 } },
      正文翻译: { type: "rich_text", rich_text: [{ plain_text: "正文" }] },
      已收藏: { type: "checkbox", checkbox: true },
    },
  });
  assert.ok(excerpt);
  assert.equal(excerpt.favorite, true);
});

test("favorite endpoints fail closed when security configuration is missing", async () => {
  const env = configuration();
  const response = await worker.fetch(new Request(url), { ...env, FAVORITE_LOGIN_LIMIT: undefined });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await worker.fetch(new Request(`${origin}/read/favorite/invalid`), env)).status, 404);
  assert.equal((await worker.fetch(new Request(url, { method: "DELETE" }), env)).status, 405);
});
