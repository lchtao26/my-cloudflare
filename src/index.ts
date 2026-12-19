import { captureException, logger } from "@sentry/core";
import { legacyReaderTarget, readerHref, readerPrefix } from "./reader/paths.ts";
import { readLogin, readLogout, readSession } from "./server/auth.ts";
import { readProgress } from "./server/progress.ts";
import { articleAction, selectionRequest } from "./server/article-actions.ts";
import { readAsset } from "./server/assets.ts";
import type { WorkerBindings } from "./server/bindings.ts";
import { readFeed } from "./server/feeds.ts";
import { einkDocument } from "./server/html.ts";
import { instapaperFeed } from "./server/instapaper.ts";
import { collectionLinks } from "./server/collection-links.ts";
import { openApiError } from "./server/open-api.ts";
import { readCollection } from "./server/collections.ts";
import { readerRequest } from "./server/reader.ts";
import { readerError } from "./server/responses.ts";
import { matchRoute } from "./server/routes.ts";
import { readWordbook } from "./server/wordbook.ts";

const worker = {
  async fetch(request: Request, env: WorkerBindings): Promise<Response> {
    const url = new URL(request.url);
    const route = matchRoute(url.pathname);
    if (route.kind === "retired-collection") return openApiError(request, "This endpoint has been retired.", 410);
    // Never forward misplaced credentials through a reader redirect.
    if (route.kind !== "collection" && url.searchParams.has("key")) return openApiError(request, "Unexpected key parameter.", 400);
    const target = legacyReaderTarget(url.pathname);
    if (target) {
      const read = request.method === "GET" || request.method === "HEAD";
      if (read || (request.method === "POST" && /^\/kindle\/(auth|logout\/?)$/.test(url.pathname))) {
        return new Response(null, { status: 307, headers: { Location: target + url.search, "Cache-Control": "no-store" } });
      }
    }
    switch (route.kind) {
      case "login":
        return readLogin(request, env);
      case "logout":
        return readLogout(request);
      case "session":
        return readSession(request, env);
      case "progress":
        return readProgress(request, env, route.code);
      case "wordbook":
        return readWordbook(request, env);
      case "collection-links":
        return collectionLinks(request, env);
      case "collection":
        return readCollection(request, env, route.scope);
      case "highlight":
        return selectionRequest(request, env, route.code);
      case "favorite":
      case "add-later":
        return articleAction(request, env, route.kind, route.code);
      case "missing-article":
        return readerError("未找到文章。", 404);
      case "missing-page": {
        if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not found", { status: 404 });
        const page = einkDocument("未找到文章", `<h1>未找到文章</h1><p>请检查链接是否完整。</p><a class="btn" href="${readerHref(readerPrefix(url.pathname))}">返回列表</a>`);
        return new Response(request.method === "HEAD" ? null : page, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
      }
      case "missing":
        return new Response("Not found", { status: 404 });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    if (route.kind === "later") return instapaperFeed(request, env);
    try {
      switch (route.kind) {
        case "cover":
        case "image":
          return await readAsset(request, env, route);
        case "feed":
          return await readFeed(request, url, env, route.source);
        default:
          return await readerRequest(request, url, env, route);
      }
    } catch (error) {
      logger.error("Failed to build RSS or reader response");
      captureException(error);
      if (route.kind === "cover" || route.kind === "image") {
        console.error("Failed to load image", error);
        return new Response("Image temporarily unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
      }
      if (route.kind === "feed") {
        console.error("Failed to build book RSS", error);
        return new Response("Feed temporarily unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
      }
      console.error("Failed to build e-ink page", error);
      return readerError(route.kind === "search" ? "搜索失败，请稍后重试。" : "暂时无法读取，请稍后重试。", 502);
    }
  },
};

export default worker;
