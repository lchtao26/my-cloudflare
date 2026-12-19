import { E_READER_PREFIX, readerPath } from "../reader/paths.ts";
import { collections } from "../reader/collections.ts";
import type { AssetRoute } from "./assets.ts";
import { NOTION_PAGE_ID } from "./content.ts";
import type { OpenApiScope } from "./open-api.ts";
import type { ReaderRoute } from "./reader.ts";
import { shareCodeId } from "./share-code.ts";

type ReadRoute = ReaderRoute | AssetRoute | { kind: "feed"; source: "books" | "excerpts" } | { kind: "later" };
type Route =
  | ReadRoute
  | { kind: "login" | "logout" | "session" | "collection-links" }
  | { kind: "progress"; code: string }
  | { kind: "collection"; scope: OpenApiScope }
  | { kind: "wordbook" }
  | { kind: "highlight" | "add-later" | "favorite"; code: string }
  | { kind: "retired-collection" }
  | { kind: "missing" | "missing-article" | "missing-page" };

export function matchRoute(path: string): Route {
  const collection = collections.find(item => item.path === path);
  if (collection) return { kind: "collection", scope: collection.scope };
  if (path.startsWith("/api/public/")) return { kind: "retired-collection" };
  switch (path) {
    case E_READER_PREFIX + "/auth":
    case "/auth":
      return { kind: "login" };
    case E_READER_PREFIX + "/logout":
    case E_READER_PREFIX + "/logout/":
    case "/logout":
    case "/logout/":
      return { kind: "logout" };
    case "/api/collection-links":
      return { kind: "collection-links" };
    case "/api/session":
      return { kind: "session" };
    case "/api/wordbook":
      return { kind: "wordbook" };
    case "/read/later.xml":
      return { kind: "later" };
    case "/book.xml":
      return { kind: "feed", source: "books" };
    case "/read.xml":
      return { kind: "feed", source: "excerpts" };
    case "/api/read":
      return { kind: "list" };
    case "/api/read/search":
      return { kind: "search" };
  }
  const progress = path.match(/^\/api\/progress\/([A-Za-z0-9]{6})$/);
  if (progress) return { kind: "progress", code: progress[1]! };
  const detail = path.match(/^\/api\/([rs])\/([0-9A-Za-z]{6})$/);
  if (detail) {
    const id = shareCodeId(detail[2]!);
    if (id === null) return { kind: "missing-article" };
    return { kind: detail[1] === "r" ? "article" : "share", id };
  }
  for (const kind of ["highlight", "add-later", "favorite"] as const) {
    const prefix = `/read/${kind}/`;
    if (path.startsWith(prefix)) return { kind, code: path.slice(prefix.length) };
  }
  const cover = path.match(/^\/book\/p\/([^/]+)$/);
  if (cover && NOTION_PAGE_ID.test(cover[1]!)) return { kind: "cover", pageId: cover[1]! };
  const image = path.match(/^\/read\/p\/([^/]+)\/([^/]+)$/);
  if (image && NOTION_PAGE_ID.test(image[1]!) && NOTION_PAGE_ID.test(image[2]!)) return { kind: "image", pageId: image[1]!, blockId: image[2]! };
  return { kind: /^\/[rs](?:\/|$)/.test(readerPath(path)) ? "missing-page" : "missing" };
}
