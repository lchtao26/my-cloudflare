import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { ReadCategory, ReaderArticle, ReaderList } from "./data.ts";
import type { ReaderAction, ReaderActionResult } from "./submit-action.ts";
import { ReaderError } from "./request.ts";

export const listKey = (category: ReadCategory) => ["reader", "list", category] as const;
export const articleKey = (code: string) => ["reader", "article", code] as const;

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

function withCacheBust(path: string, version: number | undefined): string {
  if (version === undefined) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}_=${version}`;
}

export function cacheRequest(path: string, key: string, force = false): { path: string; cache?: RequestCache } {
  const entry = readRevalidateEntry(key);
  if (!force && !entry) return { path };
  const version = entry?.version ?? nextVersion();
  return {
    path: withCacheBust(path, version),
    cache: "no-store",
  };
}

function refresh(client: QueryClient, code: string, category: ReadCategory) {
  void client.invalidateQueries({ queryKey: articleKey(code) });
  void client.invalidateQueries({ queryKey: listKey(category), refetchType: "none" }).then(() => client.invalidateQueries({ queryKey: ["reader", "infinite", category] }));
}

type Actions = NonNullable<ReaderArticle["actions"]>;

async function updateArticle(client: QueryClient, code: string, category: ReadCategory, update: (actions: Actions) => Actions) {
  revalidateReader(code);
  revalidateReader(category);
  await client.cancelQueries({ queryKey: articleKey(code) });
  client.setQueriesData<ReaderArticle>({ queryKey: articleKey(code) }, current => (current?.actions ? { ...current, actions: update(current.actions) } : current));
  refresh(client, code, category);
}

export function applyArticleResult(client: QueryClient, code: string, action: ReaderAction, result: ReaderActionResult) {
  if (action.type === "favorite") return updateArticle(client, code, "favorites", actions => ({ ...actions, favorite: Boolean(result.favorite) }));
  if (action.type === "delete") return removeHighlightFromListCaches(client, result.id ?? action.data.id, code);
  const moved = action.type === "relocate" && result.highlight;
  const marks = moved ? [moved] : result.highlights;
  if (!marks?.length) return;
  const ids = new Set(marks.map(mark => mark.id));
  return updateArticle(client, code, "highlights", actions => ({
    ...actions,
    highlights: [...actions.highlights.filter(mark => !ids.has(mark.id)), ...marks],
    unlocatedHighlights: moved ? actions.unlocatedHighlights.filter(mark => mark.id !== moved.id) : actions.unlocatedHighlights,
  }));
}

export async function removeHighlightFromListCaches(queryClient: QueryClient, id: string, code: string) {
  const pageKey = listKey("highlights");
  const infiniteKey = ["reader", "infinite", "highlights"];
  const omit = (page: ReaderList) => (page.kind === "highlights" ? { ...page, items: page.items.filter(item => item.id !== id) } : page);
  await Promise.all([queryClient.cancelQueries({ queryKey: pageKey }), queryClient.cancelQueries({ queryKey: infiniteKey })]);
  queryClient.setQueriesData<ReaderList>({ queryKey: pageKey }, page => page && omit(page));
  queryClient.setQueriesData<InfiniteData<ReaderList, number>>({ queryKey: infiniteKey }, current => current && { ...current, pages: current.pages.map(omit) });
  await updateArticle(queryClient, code, "highlights", actions => ({
    ...actions,
    highlights: actions.highlights.filter(mark => mark.id !== id),
    unlocatedHighlights: actions.unlocatedHighlights.filter(mark => mark.id !== id),
  }));
}

export function reconcileArticleOnError(queryClient: QueryClient, code: string, action: ReaderAction, error: unknown) {
  const clientRejected = error instanceof ReaderError && (error.requiresPin || (error.status >= 400 && error.status < 500));
  if (clientRejected || !((action.type === "explain" && action.data.save === "1") || action.type === "highlight" || action.type === "relocate" || action.type === "delete")) return;
  revalidateReader(code);
  revalidateReader("highlights");
  void queryClient.cancelQueries({ queryKey: articleKey(code) }).then(() => refresh(queryClient, code, "highlights"));
}
