import { captureException, logger } from "@sentry/core";
import type { ReaderField } from "./data.ts";

export const OPEN_API_FAVORITES_PATH = "/api/public/favorites";
export const OPEN_API_HIGHLIGHTS_PATH = "/api/public/highlights";
export const OPEN_API_FAVORITES_TAG = "open-api:favorites";
export const OPEN_API_HIGHLIGHTS_TAG = "open-api:highlights";
export const OPEN_API_WORDBOOK_TAG = "open-api:wordbook";
export const DEFAULT_PUBLIC_ORIGIN = "https://my-cloudflare.lichcode.workers.dev";

const OPEN_API_DEFAULT_LIMIT = 20;
const OPEN_API_MAX_LIMIT = 50;
const OPEN_API_CURSOR_VERSION = 1;
// Worst-case encoded size for a 1024-char NOTION_CURSOR: JSON escaping (<=2056B) + 1B version + 32B MAC -> 2786 base64url chars.
const OPEN_API_CURSOR_MAX_LENGTH = 2800;
const OPEN_API_CURSOR_TOKEN = /^[A-Za-z0-9_-]{44,2800}$/;
const NOTION_CURSOR = /^[\x21-\x7e]{1,1024}$/;

const BROWSER_CACHE_CONTROL = "public, max-age=60";
const FAVORITES_CDN_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600, stale-if-error=86400";
const HIGHLIGHTS_CDN_CACHE_CONTROL = "public, max-age=600, stale-while-revalidate=3600, stale-if-error=86400";
const REDIRECT_CACHE_CONTROL = "public, max-age=86400";

// Headers that either bypass Cloudflare edge cache (Authorization) or partition Workers Cache keys by default.
const FORBIDDEN_OPEN_API_HEADERS = ["authorization", "x-http-method-override", "x-http-method", "x-method-override", "x-forwarded-host", "x-host", "x-forwarded-scheme", "x-original-url", "x-rewrite-url", "forwarded", "cloudflare-workers-version-key"] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export type OpenApiScope = "favorites" | "highlights" | "wordbook";

export type OpenApiCacheContext = {
  waitUntil?: (promise: Promise<unknown>) => void;
  cache?: {
    purge?: (options: { tags?: string[]; pathPrefixes?: string[]; purgeEverything?: boolean }) => Promise<{ success: boolean; errors: Array<{ code: number; message: string }> }>;
  };
};

export type PublicArticleSummary = {
  code: string;
  title: string;
  titleLang: string;
  originalTitle: string;
  originalLang: string;
  source: string;
  author: string;
  publisher: string;
  chapter: string;
  publishedDate: string | null;
  originalUrl: string | null;
  shareUrl: string;
};

export type PublicFavoriteItem = PublicArticleSummary & {
  updatedAt: string | null;
};

export type PublicHighlightItem = {
  id: string;
  code: string;
  field: ReaderField;
  quote: string;
  createdAt: string;
  shareUrl: string;
  article: PublicArticleSummary | null;
};

export type PublicCursorPage<T> = {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
};

type FavoritesCursorPayload = { c: string };
export type HighlightsCursorPayload = { t: string; i: string };

type CursorPayloadByScope = {
  favorites: FavoritesCursorPayload;
  highlights: HighlightsCursorPayload;
  wordbook: HighlightsCursorPayload;
};

function baseHeaders(extra: Record<string, string> = {}): Headers {
  return new Headers({
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    ...extra,
  });
}

export function resolvePublicOrigin(configured: string | undefined): string | null {
  if (!configured) return DEFAULT_PUBLIC_ORIGIN;
  try {
    const parsed = new URL(configured);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function openApiError(request: Request, message: string, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(request.method === "HEAD" ? null : JSON.stringify({ error: message }), {
    status,
    headers: baseHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  });
}

export function openApiCanonicalRedirect(location: string): Response {
  return new Response(null, {
    status: 308,
    headers: baseHeaders({
      Location: location,
      "Cache-Control": REDIRECT_CACHE_CONTROL,
      "Cloudflare-CDN-Cache-Control": REDIRECT_CACHE_CONTROL,
    }),
  });
}

export function isValidNotionCursor(value: string): boolean {
  return NOTION_CURSOR.test(value);
}

export type ParsedOpenApiRequest = { ok: true; limit: number; cursor: string | null; canonicalLocation: string | null } | { ok: false; response: Response };

export function parseOpenApiRequest(request: Request): ParsedOpenApiRequest {
  if (request.method === "OPTIONS") {
    return {
      ok: false,
      response: new Response(null, {
        status: 204,
        headers: baseHeaders({
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "If-None-Match",
          "Access-Control-Max-Age": "86400",
          "Cache-Control": "public, max-age=86400",
          "Cloudflare-CDN-Cache-Control": "public, max-age=86400",
        }),
      }),
    };
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return {
      ok: false,
      response: openApiError(request, "Method not allowed.", 405, { Allow: "GET, HEAD, OPTIONS" }),
    };
  }
  for (const header of FORBIDDEN_OPEN_API_HEADERS) {
    if (request.headers.has(header)) {
      return {
        ok: false,
        response: openApiError(request, "Unsupported request header on public endpoints.", 400),
      };
    }
  }

  const url = new URL(request.url);
  const queryStart = request.url.indexOf("?");
  const hashStart = queryStart >= 0 ? request.url.indexOf("#", queryStart) : -1;
  const rawSearch = queryStart >= 0 ? (hashStart >= 0 ? request.url.slice(queryStart, hashStart) : request.url.slice(queryStart)) : "";
  let rawLimit: string | null = null;
  let rawCursor: string | null = null;

  if (rawSearch !== "") {
    // Validate the raw query string directly so bare '?', empty '&', and percent-encoding cannot bust Workers Cache.
    const rawQuery = rawSearch.slice(1);
    if (!rawQuery) {
      return { ok: false, response: openApiError(request, "Invalid query string.", 400) };
    }
    const seen = new Set<string>();
    for (const part of rawQuery.split("&")) {
      if (!part) {
        return { ok: false, response: openApiError(request, "Invalid query string.", 400) };
      }
      const eq = part.indexOf("=");
      if (eq <= 0 || part.indexOf("=", eq + 1) !== -1) {
        return { ok: false, response: openApiError(request, "Unsupported query parameter.", 400) };
      }
      const key = part.slice(0, eq);
      const value = part.slice(eq + 1);
      if (key !== "cursor" && key !== "limit") {
        return { ok: false, response: openApiError(request, "Unsupported query parameter.", 400) };
      }
      if (seen.has(key)) {
        return { ok: false, response: openApiError(request, "Duplicate query parameter.", 400) };
      }
      seen.add(key);
      if (key === "limit") rawLimit = value;
      else rawCursor = value;
    }
  }

  let limit = OPEN_API_DEFAULT_LIMIT;
  if (rawLimit !== null) {
    if (!/^[1-9]\d?$/.test(rawLimit)) {
      return { ok: false, response: openApiError(request, `Invalid limit. Expected an integer between 1 and ${OPEN_API_MAX_LIMIT}.`, 400) };
    }
    const parsed = Number(rawLimit);
    if (parsed < 1 || parsed > OPEN_API_MAX_LIMIT) {
      return { ok: false, response: openApiError(request, `Invalid limit. Expected an integer between 1 and ${OPEN_API_MAX_LIMIT}.`, 400) };
    }
    limit = parsed;
  }

  if (rawCursor !== null && !OPEN_API_CURSOR_TOKEN.test(rawCursor)) {
    return { ok: false, response: openApiError(request, "Invalid cursor.", 400) };
  }

  // Canonical query string order: cursor first, then non-default limit.
  const canonicalParts: string[] = [];
  if (rawCursor !== null) canonicalParts.push(`cursor=${rawCursor}`);
  if (limit !== OPEN_API_DEFAULT_LIMIT) canonicalParts.push(`limit=${limit}`);
  const canonicalSearch = canonicalParts.length ? `?${canonicalParts.join("&")}` : "";
  const canonicalLocation = rawSearch === canonicalSearch ? null : `${url.pathname}${canonicalSearch}`;

  return { ok: true, limit, cursor: rawCursor, canonicalLocation };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null;
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    // Reject non-canonical trailing bits so each cursor has one unique cache-key representation.
    return toBase64Url(bytes) === value ? bytes : null;
  } catch {
    return null;
  }
}

async function deriveCursorKeys(secret: string): Promise<{ macKey: CryptoKey; encKey: CryptoKey }> {
  const masterKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [macRaw, encRaw] = await Promise.all([crypto.subtle.sign("HMAC", masterKey, encoder.encode("open-api-cursor-mac:v1")), crypto.subtle.sign("HMAC", masterKey, encoder.encode("open-api-cursor-enc:v1"))]);
  const [macKey, encKey] = await Promise.all([crypto.subtle.importKey("raw", macRaw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]), crypto.subtle.importKey("raw", encRaw, { name: "AES-CTR" }, false, ["encrypt", "decrypt"])]);
  return { macKey, encKey };
}

function macInput(scope: OpenApiScope, plaintext: Uint8Array): Uint8Array<ArrayBuffer> {
  const prefix = encoder.encode(`v1:${scope}:`);
  const combined = new Uint8Array(prefix.length + plaintext.length);
  combined.set(prefix, 0);
  combined.set(plaintext, prefix.length);
  return combined;
}

export async function encodeOpenApiCursor<S extends OpenApiScope>(secret: string, scope: S, payload: CursorPayloadByScope[S]): Promise<string> {
  const { macKey, encKey } = await deriveCursorKeys(secret);
  const plaintext = encoder.encode(JSON.stringify(payload));
  // Deterministic SIV construction: the same cursor position always yields the same token for stable edge cache keys.
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", macKey, macInput(scope, plaintext)));
  const iv = mac.slice(0, 16);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CTR", counter: iv, length: 64 }, encKey, plaintext));
  const tokenBytes = new Uint8Array(1 + mac.length + ciphertext.length);
  tokenBytes[0] = OPEN_API_CURSOR_VERSION;
  tokenBytes.set(mac, 1);
  tokenBytes.set(ciphertext, 1 + mac.length);
  const token = toBase64Url(tokenBytes);
  if (token.length > OPEN_API_CURSOR_MAX_LENGTH) {
    throw new Error("Encoded cursor exceeds maximum length");
  }
  return token;
}

function isValidPayload<S extends OpenApiScope>(scope: S, value: unknown): value is CursorPayloadByScope[S] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (scope === "favorites") {
    return keys.length === 1 && typeof record.c === "string" && NOTION_CURSOR.test(record.c);
  }
  return keys.length === 2 && typeof record.t === "string" && record.t.length > 0 && record.t.length <= 64 && typeof record.i === "string" && record.i.length > 0 && record.i.length <= 64;
}

export async function decodeOpenApiCursor<S extends OpenApiScope>(secret: string, scope: S, token: string): Promise<CursorPayloadByScope[S] | null> {
  if (!OPEN_API_CURSOR_TOKEN.test(token)) return null;
  const bytes = fromBase64Url(token);
  if (!bytes || bytes.length <= 33 || bytes[0] !== OPEN_API_CURSOR_VERSION) return null;
  const mac = bytes.slice(1, 33);
  const iv = mac.slice(0, 16);
  const ciphertext = bytes.slice(33);
  const { macKey, encKey } = await deriveCursorKeys(secret);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CTR", counter: iv, length: 64 }, encKey, ciphertext));
  const valid = await crypto.subtle.verify("HMAC", macKey, mac, macInput(scope, plaintext));
  if (!valid) return null;
  try {
    const parsed: unknown = JSON.parse(decoder.decode(plaintext));
    return isValidPayload(scope, parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function weakEtag(body: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(body)));
  const hex = Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  return `W/"${hex}"`;
}

function stripWeakPrefix(tag: string): string {
  return tag.startsWith("W/") ? tag.slice(2) : tag;
}

function isOws(code: number): boolean {
  return code === 0x20 || code === 0x09;
}

function isEtagChar(code: number): boolean {
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
}

/** RFC 9110 §8.8.3 / §13.1.2 weak entity-tag list matcher. */
export function etagMatches(ifNoneMatch: string | null, currentEtag: string): boolean {
  if (!ifNoneMatch) return false;
  let pos = 0;
  const len = ifNoneMatch.length;
  while (pos < len && isOws(ifNoneMatch.charCodeAt(pos))) pos += 1;
  let end = len;
  while (end > pos && isOws(ifNoneMatch.charCodeAt(end - 1))) end -= 1;
  if (pos === end) return false;
  if (end - pos === 1 && ifNoneMatch.charCodeAt(pos) === 0x2a) return true;

  const currentOpaque = stripWeakPrefix(currentEtag);
  const tags: string[] = [];

  while (pos < end) {
    while (pos < end && (isOws(ifNoneMatch.charCodeAt(pos)) || ifNoneMatch.charCodeAt(pos) === 0x2c)) pos += 1;
    if (pos >= end) break;
    if (ifNoneMatch.startsWith("W/", pos)) pos += 2;
    if (pos >= end || ifNoneMatch.charCodeAt(pos) !== 0x22) return false;
    const quoteStart = pos;
    pos += 1;
    while (pos < end && ifNoneMatch.charCodeAt(pos) !== 0x22) {
      if (!isEtagChar(ifNoneMatch.charCodeAt(pos))) return false;
      pos += 1;
    }
    if (pos >= end || ifNoneMatch.charCodeAt(pos) !== 0x22) return false;
    tags.push(ifNoneMatch.slice(quoteStart, pos + 1));
    pos += 1;
    while (pos < end && isOws(ifNoneMatch.charCodeAt(pos))) pos += 1;
    if (pos < end) {
      if (ifNoneMatch.charCodeAt(pos) !== 0x2c) return false;
      pos += 1;
    }
  }

  return tags.includes(currentOpaque);
}

export async function openApiJsonResponse<T>(request: Request, scope: OpenApiScope, data: PublicCursorPage<T>): Promise<Response> {
  const body = JSON.stringify(data);
  const etag = await weakEtag(body);
  const cdnCacheControl = scope === "favorites" ? FAVORITES_CDN_CACHE_CONTROL : HIGHLIGHTS_CDN_CACHE_CONTROL;
  const cacheTag = { favorites: OPEN_API_FAVORITES_TAG, highlights: OPEN_API_HIGHLIGHTS_TAG, wordbook: OPEN_API_WORDBOOK_TAG }[scope];

  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: baseHeaders({
        "Access-Control-Expose-Headers": "ETag",
        "Cache-Control": BROWSER_CACHE_CONTROL,
        "Cloudflare-CDN-Cache-Control": cdnCacheControl,
        "Cache-Tag": cacheTag,
        ETag: etag,
      }),
    });
  }

  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: baseHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Expose-Headers": "ETag",
      "Cache-Control": BROWSER_CACHE_CONTROL,
      "Cloudflare-CDN-Cache-Control": cdnCacheControl,
      "Cache-Tag": cacheTag,
      ETag: etag,
    }),
  });
}

export function purgeOpenApiCache(ctx: OpenApiCacheContext | undefined, tags: string[]): void {
  const purge = ctx?.cache?.purge;
  if (!purge || !tags.length) return;
  const task = Promise.resolve()
    .then(() => purge.call(ctx.cache, { tags }))
    .then(result => {
      if (result && !result.success) {
        logger.error("Failed to purge open API cache", { tags: tags.join(","), errors: JSON.stringify(result.errors) });
      }
    })
    .catch(error => {
      captureException(error);
      console.error("Failed to purge open API cache", error);
    });
  ctx.waitUntil?.(task);
}
