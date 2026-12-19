import { queryOptions } from "@tanstack/react-query";
import { categoryTab, readCategory, readPage, type ReadCategory, type ReaderArticle, type ReaderList, type ReaderSearchResult, type PublicCursorPage } from "./data.ts";
import type { SavedWord } from "./wordbook.ts";
import { requestJson } from "./request.ts";
import { articleKey, listKey, cacheRequest } from "./reader-cache.ts";

const HIGHLIGHT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readerSearch(category: ReadCategory = "all", page = 1) {
  return {
    tab: categoryTab(category),
    page: page === 1 ? undefined : page,
  };
}

export function validateReaderSearch(search: Record<string, unknown>) {
  return readerSearch(readCategory(search.tab ?? search.category), readPage(search.page));
}

export function validateArticleSearch(search: Record<string, unknown>): { page: number | undefined; relocate?: string } {
  const page = readPage(search.page);
  const base = { page: page === 1 ? undefined : page };
  const raw = typeof search.relocate === "string" ? search.relocate.trim() : "";
  return HIGHLIGHT_UUID.test(raw) ? { ...base, relocate: raw.toLowerCase() } : base;
}

function searchParams(category: ReadCategory, page: number) {
  const search = readerSearch(category, page);
  const params = new URLSearchParams();
  if (search.tab) params.set("tab", search.tab);
  if (search.page) params.set("page", String(search.page));
  return params.size ? `?${params}` : "";
}

function articlePath(code: string, shared: boolean, page: number) {
  return `/api/${shared ? "s" : "r"}/${encodeURIComponent(code)}${shared || page === 1 ? "" : `?page=${page}`}`;
}

export function listQuery(category: ReadCategory, page: number, cache?: RequestCache) {
  return queryOptions({
    queryKey: [...listKey(category), page],
    queryFn: ({ signal }) => {
      const request = cacheRequest(`/api/read${searchParams(category, page)}`, category, cache === "reload");
      return requestJson<ReaderList>(request.path, { signal, cache: category === "highlights" || category === "favorites" ? "no-store" : (request.cache ?? cache) });
    },
    staleTime: category === "highlights" || category === "favorites" ? 0 : 60_000,
  });
}

export function searchArticles(query: string, cursor?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query });
  if (cursor) params.set("cursor", cursor);
  return requestJson<ReaderSearchResult>(`/api/read/search?${params}`, { signal, cache: "no-store" }, "搜索失败，请稍后重试。");
}

export function readSessionQuery() {
  return queryOptions({
    queryKey: ["reader", "session"] as const,
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/session", { credentials: "same-origin", cache: "no-store", signal });
      if (!response.ok) throw new Error("无法确认登录状态");
      const data = (await response.json()) as { authenticated?: boolean };
      if (!data || typeof data.authenticated !== "boolean") throw new Error("无法确认登录状态");
      return { authenticated: data.authenticated };
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function articleQuery(code: string, shared: boolean, category: ReadCategory, page: number, priority?: "low" | "high" | "auto") {
  return queryOptions({
    queryKey: [...articleKey(code), shared, category, page],
    queryFn: ({ signal }) => {
      const base = articlePath(code, shared, page);
      const request = shared ? { path: base } : cacheRequest(base, code);
      return requestJson<ReaderArticle>(request.path, { signal, cache: shared ? request.cache : "no-store", priority });
    },
    staleTime: shared ? 60_000 : 0,
  });
}

export function readWordbook(body: URLSearchParams, signal: AbortSignal) {
  return requestJson<PublicCursorPage<SavedWord>>("/api/wordbook", { method: "POST", body, signal, cache: "no-store" }, "生词本读取失败，请重试。");
}
