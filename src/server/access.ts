import { captureException } from "@sentry/core";

export type AccessBindings = {
  FAVORITE_PIN?: string;
  FAVORITE_SESSION_SECRET?: string;
  FAVORITE_LOGIN_LIMIT?: { getByName(name: string): { attempt(): Promise<boolean> } };
};

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const SESSION_COOKIE = "__Host-read-session";
const CSRF_COOKIE = "__Host-read-csrf";
const LOCAL_SESSION_COOKIE = "read-session";
const LOCAL_CSRF_COOKIE = "read-csrf";
const encoder = new TextEncoder();

export function clearedSessionCookie(request: Request): string {
  const names = cookieNames(request);
  return `${names.session}=; Path=/; Max-Age=0${names.secure}; HttpOnly; SameSite=Strict`;
}

function cookieNames(request: Request): { session: string; csrf: string; secure: string } {
  const secure = new URL(request.url).protocol === "https:";
  return secure ? { session: SESSION_COOKIE, csrf: CSRF_COOKIE, secure: "; Secure" } : { session: LOCAL_SESSION_COOKIE, csrf: LOCAL_CSRF_COOKIE, secure: "" };
}

function cookie(request: Request, name: string): string {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return "";
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[a-f0-9]{64}$/.test(value)) return null;
  return Uint8Array.from(value.match(/../g)!, part => parseInt(part, 16));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function sign(key: CryptoKey, text: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

async function sessionValid(session: string, key: CryptoKey, pin: string): Promise<boolean> {
  const [expiry, signature, ...extra] = session.split(".");
  const signed = fromHex(signature || "");
  const now = Math.floor(Date.now() / 1000);
  if (extra.length || !expiry || !/^\d{10}$/.test(expiry) || !signed || Number(expiry) <= now || Number(expiry) > now + SESSION_SECONDS) return false;
  return crypto.subtle.verify("HMAC", key, signed, encoder.encode(`session:${expiry}:${pin}`));
}

export async function readForm(request: Request, maxBytes = 4096): Promise<URLSearchParams | null> {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new URLSearchParams(new TextDecoder().decode(bytes));
}

type Submission =
  | { kind: "rejected"; reason: "origin" | "expired" | "invalid" | "unavailable"; status: 400 | 403 | 503; error: string }
  | { kind: "pin" | "missing"; status: 400 | 401 | 429; error: string; data: URLSearchParams; csrf: string }
  | { kind: "granted"; data: URLSearchParams; sessionCookie: () => Promise<string> };

export async function readerAccess(request: Request, env: AccessBindings) {
  const { FAVORITE_PIN: pin, FAVORITE_SESSION_SECRET: secret, FAVORITE_LOGIN_LIMIT: limit } = env;
  if (!pin || !/^\d{6}$/.test(pin) || !secret || secret.length < 32 || !limit) return null;
  const key = await hmacKey(secret);
  const names = cookieNames(request);
  const hasSession = await sessionValid(cookie(request, names.session), key, pin);
  const cookieToken = cookie(request, names.csrf);

  async function sessionCookie() {
    const expiry = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    const session = `${expiry}.${hex(await sign(key, `session:${expiry}:${pin}`))}`;
    return `${names.session}=${session}; Path=/; Max-Age=${SESSION_SECONDS}${names.secure}; HttpOnly; SameSite=Strict`;
  }

  return {
    hasSession,
    csrfForm() {
      const csrf = fromHex(cookieToken) ? cookieToken : hex(crypto.getRandomValues(new Uint8Array(32)));
      return { csrf, cookie: `${names.csrf}=${csrf}; Path=/${names.secure}; HttpOnly; SameSite=Strict` };
    },
    async submit(options: { maxBytes?: number; validate?: (data: URLSearchParams) => boolean } = {}): Promise<Submission> {
      if (request.headers.get("Origin") !== new URL(request.url).origin) return { kind: "rejected", reason: "origin", status: 403, error: "请求无效，请重试。" };
      const data = await readForm(request, options.maxBytes);
      const csrf = data?.get("csrf") || "";
      if (!data || !fromHex(cookieToken) || !fromHex(csrf) || !(await crypto.subtle.verify("HMAC", key, await sign(key, `csrf:${cookieToken}`), encoder.encode(`csrf:${csrf}`)))) {
        return { kind: "rejected", reason: "expired", status: 403, error: "验证已过期，请重试。" };
      }
      if (options.validate && !options.validate(data)) return { kind: "rejected", reason: "invalid", status: 400, error: "请求无效，请重试。" };
      if (!hasSession) {
        const entered = data.get("pin") || "";
        if (!entered) return { kind: "missing", status: 401, error: "验证失败，请重试。", data, csrf };
        if (!/^\d{6}$/.test(entered)) return { kind: "pin", status: 400, error: "请输入 6 位数字。", data, csrf };
        try {
          if (!(await limit.getByName("favorite-pin").attempt())) return { kind: "pin", status: 429, error: "尝试次数过多，请稍后再试。", data, csrf };
        } catch (error) {
          captureException(error);
          return { kind: "rejected", reason: "unavailable", status: 503, error: "收藏暂不可用，请稍后再试。" };
        }
        if (!(await crypto.subtle.verify("HMAC", key, await sign(key, `pin:${pin}`), encoder.encode(`pin:${entered}`)))) return { kind: "pin", status: 401, error: "密码不正确。", data, csrf };
      }
      return { kind: "granted", data, sessionCookie };
    },
  };
}
