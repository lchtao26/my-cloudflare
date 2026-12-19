import { captureException } from "@sentry/core";
import { categoryTab, readCategory, readerByline, type ReaderItem } from "../reader/data.ts";
import { einkDocument, htmlText } from "./html.ts";
import { PIN_FIELD, pinFormScript } from "./pin-form.ts";
import { readerAccess, type AccessBindings } from "./access.ts";

type ArticleAction = (input: { favorite: boolean; data: URLSearchParams }) => Promise<boolean | Record<string, unknown> | Response>;
type ArticleOptions = { favoriteArticle?: () => Promise<ReaderItem | null>; maxBytes?: number; errorMessage?: string };

export async function signedArticleRequest(request: Request, env: AccessBindings, code: string, action: ArticleAction, options: ArticleOptions): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST", "Cache-Control": "no-store" } });
  const url = new URL(request.url);
  const params = new URLSearchParams();
  const page = url.searchParams.get("page");
  const requested = url.searchParams.get("favorite");
  const tab = categoryTab(readCategory(url.searchParams.get("tab")));
  if (tab) params.set("tab", tab);
  if (page && /^[1-9]\d{0,2}$/.test(page) && page !== "1") params.set("page", page);
  const acceptsJson = request.headers.get("Accept")?.includes("application/json");
  if (!options.favoriteArticle && !acceptsJson && request.method === "GET") {
    const location = `/r/${code}` + (params.size ? `?${params}` : "");
    return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
  }
  const favoriteArticle = acceptsJson ? undefined : options.favoriteArticle;
  const returnQuery = params.size ? `?${params.toString().replaceAll("&", "&amp;")}` : "";
  const back = `<p><a class="btn" href="/r/${code}${returnQuery}">返回文章</a></p>`;
  if (requested === "0" || requested === "1") params.set("favorite", requested);
  const query = params.size ? `?${params.toString().replaceAll("&", "&amp;")}` : "";

  function reply(status: number, data: object, body: string, cookie?: string, nonce?: string): Response {
    const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (cookie) headers.set("Set-Cookie", cookie);
    if (!favoriteArticle) return Response.json(data, { status, headers });
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Referrer-Policy", "same-origin");
    headers.set("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; ${nonce ? `script-src 'nonce-${nonce}'; ` : ""}form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
    return new Response(einkDocument(requested === "0" ? "取消收藏" : "收藏", body), { status, headers });
  }

  const access = await readerAccess(request, env);
  if (!access) return reply(503, { error: "收藏暂不可用，请先完成配置。" }, `<h1>收藏暂不可用</h1><p>请先完成配置。</p>${back}`);
  const { hasSession } = access;
  const nonce = favoriteArticle && !hasSession ? crypto.randomUUID().replaceAll("-", "") : "";

  function form(token: string, desired: boolean, item: ReaderItem | null, error = "") {
    const { source, author } = item ? readerByline(item) : { source: "", author: "" };
    const byline = [source, author].filter(Boolean).join(" · ");
    return [
      `<h1>${item ? htmlText(item.title) : `文章 ${code}`}</h1>`,
      byline ? `<p class="article-byline">${htmlText(byline)}</p>` : "",
      error ? `<p role="alert">${htmlText(error)}</p>` : "",
      `<form id="favorite-form" method="post" action="/read/favorite/${code}${query}">`,
      `<input type="hidden" name="csrf" value="${token}" />`,
      hasSession ? "" : PIN_FIELD,
      `<button type="submit" class="btn">确认${desired ? "收藏" : "取消收藏"}</button>`,
      "</form>",
      back,
      hasSession ? "" : `<script nonce="${nonce}">${pinFormScript("favorite-form")}</script>`,
      `<style>
body { display: flex; min-height: 100vh; text-align: center; }
main { width: 100%; max-width: 22rem; margin: auto; }
#favorite-form .pin-wrap + .btn { margin-top: 1rem; }
#favorite-form button.btn { width: 100%; color: var(--paper); background: var(--ink); }
.btn:focus { position: relative; outline: none; }
.btn:focus:not(:active)::after {
  content: "";
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
}
</style>`,
    ].join("\n");
  }

  if (request.method === "GET") {
    const { csrf, cookie } = access.csrfForm();
    if (!favoriteArticle) return reply(200, { authenticated: hasSession, csrf }, "", cookie);
    const item = await favoriteArticle().catch(error => {
      captureException(error);
      return null;
    });
    return reply(200, {}, form(csrf, requested !== "0", item), cookie, nonce);
  }
  const target = (data: URLSearchParams) => data.get("favorite") ?? requested ?? "1";
  const submission = await access.submit({ maxBytes: options.maxBytes, validate: data => ["0", "1"].includes(target(data)) });
  if (submission.kind !== "granted") {
    const { kind, status, error } = submission;
    if (kind === "rejected") {
      const body = {
        origin: `<h1>请求无效</h1>${back}`,
        expired: `<h1>页面已过期</h1><p>请返回文章后重试。</p>${back}`,
        invalid: `<h1>请求无效</h1>${back}`,
        unavailable: `<h1>收藏暂不可用</h1><p>请稍后再试。</p>${back}`,
      };
      return reply(status, { error }, body[submission.reason]);
    }
    if (!favoriteArticle) {
      if (kind === "missing") return reply(401, { requiresPin: true }, "");
      return reply(status, { error, ...(status === 401 && { requiresPin: true }) }, "");
    }
    const body = form(submission.csrf, target(submission.data) === "1", null, kind === "missing" ? "请输入 6 位数字。" : error);
    return reply(kind === "missing" ? 400 : status, {}, body, undefined, nonce);
  }
  const { data } = submission;
  const favorite = target(data) === "1";
  try {
    const result = await action({ favorite, data });
    if (!result) return reply(404, { error: "未找到文章。" }, `<h1>未找到文章</h1>${back}`);
    const cookie = await submission.sessionCookie();
    if (result instanceof Response) {
      result.headers.append("Set-Cookie", cookie);
      return result;
    }
    return reply(200, { ok: true, favorite, ...(typeof result === "object" ? result : {}) }, `<h1>${favorite ? "已收藏" : "已取消收藏"}</h1>${back}`, cookie);
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof Response) {
      if (error.status >= 500) captureException(new Error(`Article operation returned ${error.status}`));
      return error;
    }
    captureException(error);
    return reply(502, { error: options.errorMessage || "收藏失败，请稍后再试。" }, `<h1>收藏失败</h1><p>请稍后再试。</p>${back}`);
  }
}
