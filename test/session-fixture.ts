import assert from "node:assert/strict";
import worker from "../src/index.ts";
import type { AccessBindings } from "../src/server/access.ts";

export async function loginCookie(origin: string, env: AccessBindings) {
  const url = origin + "/auth";
  const form = await worker.fetch(new Request(url), env);
  const cookie = form.headers.get("set-cookie")!.split(";")[0]!;
  const csrf = cookie.split("=")[1]!;
  const login = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie }, body: new URLSearchParams({ csrf, pin: env.FAVORITE_PIN! }) }), env);
  assert.equal(login.status, 303);
  return login.headers.get("set-cookie")!.split(";")[0]!;
}
