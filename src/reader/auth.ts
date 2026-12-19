import { clearedSessionCookie, favoriteRequest, isReadAuthorized, type FavoriteBindings } from "./favorite.ts";
import { PIN_FIELD, pinFormScript } from "../server/pin-form.ts";
import { isKindleBrowser } from "./kindle.ts";
import { EINK_STYLE } from "./style.ts";

const AUTH_STYLE = `
body.auth-page {
  --key-size: 72px;
  display: flex;
  min-height: 100vh;
  padding: 20px 16px;
  padding-top: calc(20px + env(safe-area-inset-top,0px));
  padding-bottom: calc(20px + env(safe-area-inset-bottom,0px));
  text-align: center;
}
.auth-page main { width: 100%; max-width: 19rem; margin: auto; }
.auth-lock { display: block; margin: 0 auto 18px; }
#auth-form > p:first-of-type { margin: 0 0 12px; }
#auth-form label { font: 600 21px/1.45 var(--ui); }
#auth-form .pin-enhanced { max-width: 218px; margin: auto; }
#auth-form .pin-slots { align-items: center; justify-content: space-around; }
#auth-form .pin-slots span {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  background: transparent;
  border: 1.5px solid var(--muted);
  border-radius: 50%;
}
#auth-form input#pin + .pin-slots .filled { background: var(--ink); border-color: var(--ink); }
#auth-form .pin-slots .filled::after { display: none; }
#auth-form input#pin:focus + .pin-slots .active { outline: none; border-color: var(--ink); }
html:not([data-reader-pointer]) #auth-form input#pin:focus + .pin-slots .active {
  position: relative;
}
html:not([data-reader-pointer]) #auth-form input#pin:focus + .pin-slots .active::before {
  content: "";
  position: absolute;
  top: 20px;
  width: 14px;
  border-bottom: 2px solid var(--ink);
}
.auth-feedback { min-height: 44px; color: var(--muted); font: 14px/1.5 var(--ui); }
#auth-form #auth-error { margin: 0; font: 14px/1.5 var(--ui); }
#auth-form .btn {
  width: 100%;
  min-height: 46px;
  border: 0;
  border-radius: 24px;
  color: var(--paper);
  background: var(--ink);
  font: 600 16px/1.4 var(--ui);
}
#auth-form .pin-enhanced ~ .btn, .auth-keys button { display: none; }
.auth-keys a, .auth-keys button {
  position: relative;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink);
  font: 500 16px/1 var(--ui);
  -webkit-tap-highlight-color: transparent;
}
.auth-keys a { display: inline-flex; min-width: 56px; min-height: 44px; }
.has-keypad .auth-keys {
  display: grid;
  grid-template-columns: repeat(3, var(--key-size));
  grid-auto-rows: var(--key-size);
  grid-row-gap: 16px;
  justify-content: space-between;
  max-width: 284px;
  margin: auto;
}
.has-keypad .auth-keys button { display: flex; }
.auth-keys button[value] { background: var(--wash); font: 400 29px/1 var(--ui); }
.kindle-scribe .auth-keys button[value] { border: 1px solid var(--rule); }
.auth-keys button:disabled { opacity: .3; }
@media (hover:hover) and (pointer:fine) {
  .auth-keys button:enabled:hover, .auth-keys a:hover { background: var(--rule); }
}
.auth-keys button:enabled:active, .auth-keys a:active { background: var(--ink); color: var(--paper); }
.auth-keys button:focus, .auth-keys a:focus { outline: none; }
html:not([data-reader-pointer]) .auth-keys :focus::after {
  content: "";
  position: absolute;
  bottom: 6px;
  left: 50%;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
}
@media (max-width: 355px), (max-height: 640px) {
  body.auth-page { --key-size: 62px; }
  .has-keypad .auth-keys { max-width: 250px; grid-row-gap: 12px; }
  .auth-lock { margin-bottom: 10px; }
  .auth-feedback { min-height: 32px; }
}
@media (max-height: 500px) {
  body.auth-page { --key-size: 52px; padding: 10px; }
  .has-keypad .auth-keys { width: 212px; grid-row-gap: 8px; }
  .auth-keys button[value] { font-size: 24px; }
  .auth-keys a { min-width: 0; }
}
@media (max-height: 500px) and (min-width: 480px) {
  .auth-page main.has-keypad { max-width: 540px; display: flex; align-items: center; }
  #auth-form { flex: 1; }
  .has-keypad .auth-keys { margin: 0 12px 0 24px; }
}
@media (forced-colors: active) {
  #auth-form .pin-enhanced ~ .btn { display: block; }
}
`;

function loginKeys(next: string) {
  const digit = (n: number) => `<button type="button" value="${n}">${n}</button>`;
  return [
    '<div class="auth-keys" id="auth-keys" role="group" aria-label="数字键盘">',
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit),
    `<a class="auth-cancel" href="${next}">取消</a>`,
    digit(0),
    '<button type="button" id="auth-erase" aria-label="删除一位" disabled><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-7-7zM12 9l6 6m0-6-6 6"/></svg></button>',
    "</div>",
  ].join("");
}

// Feed the existing password input so autofill, paste and keypad taps share one submit path.
const KEYPAD_SCRIPT = `(function(){
  var pin = document.getElementById("pin");
  var keys = document.getElementById("auth-keys");
  var erase = document.getElementById("auth-erase");
  var error = document.getElementById("auth-error");
  var progress = document.getElementById("auth-progress");
  if (!pin.parentElement.classList.contains("pin-enhanced") || window.matchMedia("(forced-colors: active)").matches) return;
  function edit(key) {
    if (pin.value.length >= 6 && key !== "Backspace") return;
    pin.value = key === "Backspace" ? pin.value.slice(0, -1) : pin.value + key;
    pin.dispatchEvent(new Event("input", { bubbles: true }));
  }
  keys.addEventListener("click", function(e) {
    var button = e.target.closest("button");
    if (button) edit(button === erase ? "Backspace" : button.value);
  });
  document.addEventListener("pointerdown", function() {
    document.documentElement.setAttribute("data-reader-pointer", "");
  });
  document.addEventListener("keydown", function(e) {
    if (e.key === "Tab") document.documentElement.removeAttribute("data-reader-pointer");
    if (e.target === pin || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (/^[0-9]$/.test(e.key) || e.key === "Backspace") {
      e.preventDefault();
      edit(e.key);
    }
  });
  pin.addEventListener("input", function(e) {
    if (e.isComposing) return;
    if (/[^0-9]/.test(pin.value)) pin.value = pin.value.replace(/[^0-9]/g, "");
    erase.disabled = !pin.value.length;
    progress.textContent = pin.value.length === 6 ? "正在登录…" : "";
    if (error) {
      error.textContent = "";
      pin.removeAttribute("aria-invalid");
    }
  }, true);
  erase.disabled = !pin.value.length;
  pin.setAttribute("inputmode", "none");
  keys.parentElement.classList.add("has-keypad");
})();`;

export async function protectRead(request: Request, env: FavoriteBindings): Promise<Response | null> {
  const url = new URL(request.url);
  // Pages and article data load without a session. Only saved progress stays behind the PIN.
  if (!/^\/api\/progress\/[A-Za-z0-9]{6}$/.test(url.pathname)) return null;
  if (await isReadAuthorized(request, env)) return null;
  return Response.json({ error: "请先授权。" }, { status: 401, headers: { "Cache-Control": "no-store" } });
}

export async function readSession(request: Request, env: FavoriteBindings & { OPENAI_API_KEY?: string; AI302_API_KEY?: string }): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  const authenticated = await isReadAuthorized(request, env);
  const key = env.OPENAI_API_KEY?.trim();
  const openaiAvailable = authenticated && key && key !== env.AI302_API_KEY?.trim();
  return new Response(request.method === "HEAD" ? null : JSON.stringify({ authenticated, ...(openaiAvailable && { openaiAvailable }) }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function isCrossOriginSource(value: string | null, expectedOrigin: string): boolean {
  if (!value) return false;
  try {
    return new URL(value).origin !== expectedOrigin;
  } catch {
    return true;
  }
}

export function readLogout(request: Request): Response {
  if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST", "Cache-Control": "no-store" } });
  const origin = new URL(request.url).origin;
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== origin) return new Response("请求无效，请重试。", { status: 403, headers: { "Cache-Control": "no-store" } });
  } else {
    const purpose = (request.headers.get("Sec-Purpose") || request.headers.get("Purpose") || "").toLowerCase();
    if (purpose.includes("prefetch") || purpose.includes("prerender")) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    const mode = request.headers.get("Sec-Fetch-Mode");
    const site = request.headers.get("Sec-Fetch-Site");
    if ((mode && mode !== "navigate") || site === "cross-site") return new Response("请求无效，请重试。", { status: 403, headers: { "Cache-Control": "no-store" } });
    if (isCrossOriginSource(request.headers.get("Origin"), origin) || isCrossOriginSource(request.headers.get("Referer"), origin)) {
      return new Response("请求无效，请重试。", { status: 403, headers: { "Cache-Control": "no-store" } });
    }
  }
  return new Response(null, { status: 303, headers: { Location: "/reader", "Cache-Control": "no-store", "Set-Cookie": clearedSessionCookie(request) } });
}

function destination(url: URL): string {
  const value = url.searchParams.get("next") || "/reader";
  try {
    const target = new URL(value, url.origin);
    if (target.origin === url.origin && /^\/(?:reader|settings|r\/[A-Za-z0-9]{6})\/?$/.test(target.pathname)) {
      return target.pathname + target.search + target.hash;
    }
  } catch {
    /* Use the list if the destination is invalid. */
  }
  return "/reader";
}

export async function readLogin(request: Request, env: FavoriteBindings): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
  const url = new URL(request.url);
  const next = destination(url);
  if (request.method === "GET" && (await isReadAuthorized(request, env))) return Response.redirect(new URL(next, url.origin), 303);
  const headers = new Headers(request.headers);
  headers.set("Accept", "application/json");
  let error = "";
  let status = 200;
  if (request.method === "POST") {
    const result = await favoriteRequest(
      new Request(request, { headers }),
      env,
      "000000",
      async () => ({ verified: true }),
      () => "",
    );
    if (result.ok) {
      const responseHeaders = new Headers({ Location: next, "Cache-Control": "no-store" });
      const session = result.headers.get("Set-Cookie");
      if (session) responseHeaders.append("Set-Cookie", session);
      return new Response(null, { status: 303, headers: responseHeaders });
    }
    status = result.status;
    const body: { error?: string } = await result.json<{ error?: string }>().catch(() => ({}));
    error = body.error || "验证失败，请重试。";
  }
  const tokenResponse = await favoriteRequest(
    new Request(request.url, { method: "GET", headers }),
    env,
    "000000",
    async () => true,
    () => "",
  );
  if (!tokenResponse.ok) return new Response("授权服务暂不可用，请稍后再试。", { status: 503, headers: { "Cache-Control": "no-store" } });
  const { csrf } = await tokenResponse.json<{ csrf: string }>();
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const responseHeaders = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  });
  const csrfCookie = tokenResponse.headers.get("Set-Cookie");
  if (csrfCookie) responseHeaders.append("Set-Cookie", csrfCookie);
  const pinField = error ? PIN_FIELD.replace('id="pin"', 'id="pin" aria-invalid="true" aria-describedby="auth-error"') : PIN_FIELD;
  const kindleClass = isKindleBrowser(request.headers.get("User-Agent") || "") ? ' class="kindle-scribe"' : "";
  return new Response(
    [
      `<!doctype html><html lang="zh-CN"${kindleClass}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="application-name" content="Reader"><meta name="apple-mobile-web-app-title" content="Reader"><title>登录 · Reader</title><style>${EINK_STYLE}${AUTH_STYLE}</style></head>`,
      '<body class="auth-page"><main><h1 class="visually-hidden">登录</h1>',
      `<form id="auth-form" method="post" action="/auth?next=${encodeURIComponent(next)}">`,
      '<svg class="auth-lock" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" aria-hidden="true"><rect x="4.5" y="10" width="15" height="11" rx="3"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2"/></svg>',
      `<input type="hidden" name="csrf" value="${escape(csrf)}">${pinField}`,
      `<div class="auth-feedback">${error ? `<p id="auth-error" role="alert">${escape(error)}</p>` : ""}<div id="auth-progress" role="status"></div></div>`,
      '<button class="btn" type="submit">进入阅读</button></form>',
      loginKeys(escape(next)),
      "</main>",
      `<script nonce="${nonce}">${pinFormScript("auth-form")}</script>`,
      `<script nonce="${nonce}">${KEYPAD_SCRIPT}</script></body></html>`,
    ].join(""),
    { status, headers: responseHeaders },
  );
}
