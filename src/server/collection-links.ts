import { collections } from "../reader/collections.ts";
import { readerAccess } from "./access.ts";
import type { WorkerBindings } from "./bindings.ts";
import { openApiError, resolvePublicOrigin, type OpenApiScope } from "./open-api.ts";

const encoder = new TextEncoder();
const hexKey = /^[a-f0-9]{64}$/;

function bytes(hex: string) {
  return Uint8Array.from(hex.match(/../g)!, pair => parseInt(pair, 16));
}

async function signer(request: Request, env: WorkerBindings) {
  const secret = env.COLLECTION_LINK_SECRET;
  const primary = env.PUBLIC_ORIGIN && resolvePublicOrigin(env.PUBLIC_ORIGIN);
  if (!secret || !hexKey.test(secret) || !primary) return null;
  const { origin, protocol, hostname } = new URL(request.url);
  if (protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return null;
  const alias = primary.startsWith("https://") && protocol === "https:" && origin === env.COLLECTION_LINK_ALIAS;
  if (origin !== primary && !alias) return null;
  const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const message = (scope: OpenApiScope) => encoder.encode(`reader-collection-read:v1\n${origin}\n${scope}`);
  return { key, message, origin };
}

export async function authorizeCollection(request: Request, env: WorkerBindings, scope: OpenApiScope, credential: string) {
  const signing = hexKey.test(credential) && (await signer(request, env));
  if (!signing || !(await crypto.subtle.verify("HMAC", signing.key, bytes(credential), signing.message(scope)))) {
    return openApiError(request, "Invalid collection link.", 403);
  }
  return signing.origin;
}

export async function collectionLinks(request: Request, env: WorkerBindings) {
  const headers = new Headers({ "Cache-Control": "private, no-store", "Cloudflare-CDN-Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
  if (request.method !== "POST") {
    headers.set("Allow", "POST");
    return new Response(null, { status: 405, headers });
  }
  const url = new URL(request.url);
  if (url.search || (request.body && !(await request.body.getReader().read()).done)) return new Response(null, { status: 400, headers });
  if (request.headers.get("Origin") !== url.origin) return new Response(null, { status: 403, headers });
  const access = await readerAccess(request, env);
  if (!access) return Response.json({ error: "登录暂不可用。" }, { status: 503, headers });
  if (!access.hasSession) return Response.json({ error: "请重新登录。" }, { status: 401, headers });
  const signing = await signer(request, env);
  if (!signing) return Response.json({ error: "只读链接暂不可用。" }, { status: 503, headers });
  const links: Record<string, string> = {};
  for (const { scope, path } of collections) {
    const signature = await crypto.subtle.sign("HMAC", signing.key, signing.message(scope));
    const credential = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("");
    links[scope] = signing.origin + path + "?key=" + credential;
  }
  return Response.json({ links }, { headers });
}
