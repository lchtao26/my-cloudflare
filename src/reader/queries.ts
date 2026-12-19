import type { ReaderAiProvider } from "./ai-provider.ts";
import { queryOptions, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { categoryTab, readCategory, readPage, type ReadCategory, type ReaderArticle, type ReaderList, type ReaderSearchResult, type ResolvedHighlight } from "./data.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { checkAbort, EXPLANATION_STREAM_TYPE, InvalidExplanationStream, isReaderAiAction, readStreamLines, type ExplanationFrame, type ReaderAiAction } from "./explanation-stream.ts";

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

export class ReaderError extends Error {
  readonly status: number;
  readonly requiresPin: boolean;

  constructor(message: string, status: number, requiresPin = false) {
    super(message);
    this.status = status;
    this.requiresPin = requiresPin;
  }
}

const REVALIDATE_MS = 300_000;
const REVALIDATE_STORAGE_PREFIX = "reader-revalidate:";
type RevalidateEntry = { until: number; version: number };
const revalidateEntries = new Map<string, RevalidateEntry>();
let revalidateCounter = 0;

function nextVersion(): number {
  const now = Date.now();
  revalidateCounter = now > revalidateCounter ? now : revalidateCounter + 1;
  return revalidateCounter;
}

function getSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

function readRevalidateEntry(key: string): RevalidateEntry | undefined {
  const now = Date.now();
  const inMemory = revalidateEntries.get(key);
  if (inMemory) {
    if (inMemory.until > now) return inMemory;
    revalidateEntries.delete(key);
  }
  const storage = getSessionStorage();
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(REVALIDATE_STORAGE_PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<RevalidateEntry>;
    if (typeof parsed.until === "number" && typeof parsed.version === "number" && parsed.until > now) {
      const entry = { until: parsed.until, version: parsed.version };
      revalidateEntries.set(key, entry);
      return entry;
    }
    storage.removeItem(REVALIDATE_STORAGE_PREFIX + key);
  } catch {
    /* Storage can be disabled. */
  }
  return undefined;
}

export function revalidateReader(key: string) {
  const entry = { until: Date.now() + REVALIDATE_MS, version: nextVersion() };
  revalidateEntries.set(key, entry);
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(REVALIDATE_STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    /* Storage can be disabled. */
  }
}

export async function updateArticleCache(queryClient: QueryClient, code: string, listCategory: ReadCategory, updater: (current: ReaderArticle) => ReaderArticle) {
  revalidateReader(code);
  revalidateReader(listCategory);
  await queryClient.cancelQueries({ queryKey: articleKey(code) });
  queryClient.setQueriesData<ReaderArticle>({ queryKey: articleKey(code) }, current => (current ? updater(current) : current));
  void queryClient.invalidateQueries({ queryKey: articleKey(code) });
  void queryClient.invalidateQueries({ queryKey: listKey(listCategory), refetchType: "none" }).then(() => queryClient.invalidateQueries({ queryKey: ["reader", "infinite", listCategory] }));
}

export async function removeHighlightFromListCaches(queryClient: QueryClient, id: string, code: string) {
  revalidateReader("highlights");
  revalidateReader(code);
  await Promise.all([queryClient.cancelQueries({ queryKey: articleKey(code) }), queryClient.cancelQueries({ queryKey: listKey("highlights") }), queryClient.cancelQueries({ queryKey: ["reader", "infinite", "highlights"] })]);
  queryClient.setQueriesData<ReaderList>({ queryKey: listKey("highlights") }, current => (current && current.kind === "highlights" ? { ...current, items: current.items.filter(item => item.id !== id) } : current));
  queryClient.setQueriesData<InfiniteData<ReaderList, number>>({ queryKey: ["reader", "infinite", "highlights"] }, current =>
    current
      ? {
          ...current,
          pages: current.pages.map(page => (page.kind === "highlights" ? { ...page, items: page.items.filter(item => item.id !== id) } : page)),
        }
      : current,
  );
  queryClient.setQueriesData<ReaderArticle>({ queryKey: articleKey(code) }, current =>
    current?.actions
      ? {
          ...current,
          actions: {
            ...current.actions,
            highlights: current.actions.highlights.filter(mark => mark.id !== id),
            unlocatedHighlights: current.actions.unlocatedHighlights.filter(mark => mark.id !== id),
          },
        }
      : current,
  );
  void queryClient.invalidateQueries({ queryKey: articleKey(code) });
  void queryClient.invalidateQueries({ queryKey: listKey("highlights"), refetchType: "none" }).then(() => queryClient.invalidateQueries({ queryKey: ["reader", "infinite", "highlights"] }));
}

export function reconcileArticleOnError(queryClient: QueryClient, code: string, action: ReaderAction, error: unknown) {
  const clientRejected = error instanceof ReaderError && (error.requiresPin || (error.status >= 400 && error.status < 500));
  if (clientRejected || !((action.type === "explain" && action.data.save === "1") || action.type === "highlight" || action.type === "relocate" || action.type === "delete")) return;
  revalidateReader(code);
  revalidateReader("highlights");
  void queryClient
    .cancelQueries({ queryKey: articleKey(code) })
    .then(() => Promise.all([queryClient.invalidateQueries({ queryKey: articleKey(code) }), queryClient.invalidateQueries({ queryKey: listKey("highlights"), refetchType: "none" }).then(() => queryClient.invalidateQueries({ queryKey: ["reader", "infinite", "highlights"] }))]));
}

function withCacheBust(path: string, version: number | undefined): string {
  if (version === undefined) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}_=${version}`;
}

function cacheRequest(path: string, key: string, force = false): { path: string; cache?: RequestCache } {
  const entry = readRevalidateEntry(key);
  if (!force && !entry) return { path };
  const version = entry?.version ?? nextVersion();
  return {
    path: withCacheBust(path, version),
    cache: "no-store",
  };
}

function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

async function requestJson<T>(path: string, init?: RequestInit, fallback = "暂时无法读取，请稍后重试。", read?: (response: Response) => Promise<T>): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new ReaderError(fallback, 0);
  }
  if (!response.ok) {
    const data = await response.json<{ error?: string; requiresPin?: boolean }>().catch(() => null);
    throw new ReaderError(data?.error || fallback, response.status, data?.requiresPin);
  }
  try {
    return await (read ? read(response) : response.json());
  } catch (error) {
    if (error instanceof ReaderError || isAbort(error)) throw error;
    throw new ReaderError(fallback, response.status);
  }
}

export const listKey = (category: ReadCategory) => ["reader", "list", category] as const;
const articleKey = (code: string) => ["reader", "article", code] as const;

function articlePath(code: string, shared: boolean, page: number) {
  return `/api/${shared ? "s" : "r"}/${encodeURIComponent(code)}${shared || page === 1 ? "" : `?page=${page}`}`;
}

export function listQuery(category: ReadCategory, page: number, cache?: RequestCache) {
  return queryOptions({
    queryKey: [...listKey(category), page],
    queryFn: ({ signal }) => {
      const request = cacheRequest(`/api/read${searchParams(category, page)}`, category, cache === "reload");
      return requestJson<ReaderList>(request.path, { signal, cache: request.cache ?? cache });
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
      const data = (await response.json()) as { authenticated?: boolean; openaiAvailable?: boolean };
      if (!data || typeof data.authenticated !== "boolean") throw new Error("无法确认登录状态");
      const { authenticated } = data;
      return { authenticated, openaiAvailable: authenticated && data.openaiAvailable === true };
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
      return requestJson<ReaderArticle>(request.path, { signal, cache: request.cache, priority });
    },
    staleTime: shared ? 60_000 : 0,
  });
}

type ReaderActionResult = {
  favorite?: boolean;
  explanation?: string;
  markdown?: MarkdownNode[];
  highlight?: ResolvedHighlight;
  highlights?: ResolvedHighlight[];
  id?: string;
};

type ReaderActionResponse = ReaderActionResult & { direct?: unknown };

async function readExplanationAction(response: Response, signal: AbortSignal | undefined, onText: (text: string) => void, action: ReaderAiAction): Promise<ReaderActionResponse> {
  let text = "";
  const result = response.headers.get("content-type")?.toLowerCase().startsWith(EXPLANATION_STREAM_TYPE)
    ? await readStreamLines(response, signal, line => {
        if (!line) return;
        const frame = JSON.parse(line) as ExplanationFrame<ReaderActionResult> | null;
        if (frame?.type === "delta" && typeof frame.delta === "string") {
          if (frame.delta) {
            text += frame.delta;
            onText(text);
          }
          return;
        }
        if (frame?.type === "result" && typeof frame.result?.explanation === "string") return frame.result;
        if (frame?.type === "error" && typeof frame.error === "string" && Number.isInteger(frame.status)) throw new ReaderError(frame.error, frame.status);
        throw new InvalidExplanationStream();
      }).catch(error => {
        if (error instanceof ReaderError || isAbort(error)) throw error;
        throw new ReaderError(action === "study" ? "学习连接已中断，请重试。" : "解释连接已中断，请重试。", 502);
      })
    : await response.json<ReaderActionResponse>();
  checkAbort(signal);
  if (!text && result.explanation) onText(result.explanation);
  checkAbort(signal);
  return result;
}

export type ReaderAction = {
  type: "favorite" | "add-later" | "save-word" | "delete-word" | "highlight" | "relocate" | "delete" | ReaderAiAction;
  data: Record<string, string> & { provider?: ReaderAiProvider };
};

export async function performAction(code: string, action: ReaderAction, pin?: string, signal?: AbortSignal, article?: ReaderArticle, onText?: (text: string) => void): Promise<ReaderActionResult> {
  checkAbort(signal);
  const endpoint = action.type === "favorite" || action.type === "add-later" ? action.type : "highlight";
  const path = `/read/${endpoint}/${encodeURIComponent(code)}`;
  const options = { cache: "no-store" as const, signal };
  const aiAction = isReaderAiAction(action.type) ? action.type : undefined;
  const requestDirect = aiAction !== undefined && action.data.provider === "openai";
  const directArticle = requestDirect ? article : undefined;
  if (requestDirect && !directArticle) throw new ReaderError("正文尚未加载，请稍后重试。", 503);
  const { csrf, authenticated } = await requestJson<{ csrf: string; authenticated: boolean }>(path, options, "无法验证身份。");
  checkAbort(signal);
  if (!authenticated && !pin) throw new ReaderError("请输入 6 位密码。", 401, true);
  if (!authenticated && endpoint === "highlight") {
    // Establish the session before an AI or D1 action so service errors
    // leave the user authenticated for the next attempt.
    await requestJson(path, { ...options, method: "POST", body: new URLSearchParams({ csrf, action: "verify", pin: pin! }) }, "验证失败，请重试。");
  }
  checkAbort(signal);
  const data = aiAction ? { ...action.data, action: aiAction } : action.data;
  const body = new URLSearchParams({ ...data, ...(aiAction && onText ? { stream: "1" } : {}), csrf, ...(pin && endpoint !== "highlight" ? { pin } : {}) });
  if (requestDirect) body.set("direct", "1");
  else if (aiAction) body.delete("direct");
  const { direct, ...result } = await requestJson<ReaderActionResponse>(
    path,
    {
      ...options,
      method: "POST",
      body,
      ...(requestDirect ? { redirect: "error" } : {}),
    },
    "操作失败，请稍后重试。",
    aiAction && !requestDirect && onText ? response => readExplanationAction(response, signal, onText, aiAction) : undefined,
  );
  checkAbort(signal);
  if (!directArticle) return result;
  const { runDirectAi, DirectError } = await import("./ai.ts");
  try {
    return { ...result, ...(await runDirectAi(direct, directArticle, data, signal, onText)) };
  } catch (error) {
    if (isAbort(error) || error instanceof DirectError) throw error;
    throw new ReaderError("AI 请求失败，请重试。", 502);
  }
}

export function readWordbook<T>(body: URLSearchParams, signal: AbortSignal) {
  return requestJson<T>("/api/wordbook", { method: "POST", body, signal, cache: "no-store" }, "单词本读取失败，请重试。");
}
