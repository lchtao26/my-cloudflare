import { QueryClient } from "@tanstack/react-query";
import assert from "node:assert/strict";
import test from "node:test";
import { articleKey, reconcileArticleOnError } from "../src/reader/reader-cache.ts";
import { ReaderError } from "../src/reader/request.ts";
import { submitReaderAction } from "../src/reader/submit-action.ts";

const action = { type: "explain", data: { field: "translation", start: "0", end: "4", quote: "选中文本", save: "1" } } as const;

test("PIN verification and the subsequent AI request stay same-origin and separate", async t => {
  const submissions: URLSearchParams[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "/read/highlight/abcdef");
    assert.equal(init?.credentials, "same-origin");
    if (!init?.method) return Response.json({ csrf: "token", authenticated: false });
    const body = init.body as URLSearchParams;
    submissions.push(body);
    if (body.get("action") === "verify") return Response.json({ verified: true });
    assert.equal(init.redirect, "error");
    return Response.json({ explanation: "解释" });
  });
  await assert.rejects(submitReaderAction("abcdef", action), (error: unknown) => error instanceof ReaderError && error.requiresPin);
  assert.equal(submissions.length, 0);
  const text: string[] = [];
  const result = await submitReaderAction("abcdef", action, { pin: "012345", onText: s => text.push(s) });
  assert.deepEqual(
    submissions.map(form => Object.fromEntries(form.entries())),
    [
      { csrf: "token", action: "verify", pin: "012345" },
      { csrf: "token", action: "explain", ...action.data, stream: "1" },
    ],
  );
  assert.equal(result.explanation, "解释");
  assert.deepEqual(text, ["解释"]);
});

test("dismissal during session lookup cannot start an AI post", async t => {
  const controller = new AbortController();
  const requests = t.mock.method(globalThis, "fetch", async () => {
    controller.abort();
    return Response.json({ csrf: "token", authenticated: true });
  });
  await assert.rejects(submitReaderAction("abcdef", action, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(requests.mock.callCount(), 1);
});

test("a legacy credential response cannot start a provider call or reach the UI", async t => {
  const requests = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "/read/highlight/abcdef");
    return Response.json(init?.method ? { direct: { kind: "openai", apiKey: "example-legacy-key" } } : { csrf: "token", authenticated: true });
  });
  await assert.rejects(submitReaderAction("abcdef", action, { onText: () => assert.fail("credential displayed") }), (error: unknown) => error instanceof ReaderError && !error.message.includes("example-legacy-key"));
  assert.equal(requests.mock.callCount(), 2);
});

test("provider failure keeps the PIN prompt closed and reconciles a possibly saved highlight", async t => {
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => (init?.method ? Response.json({ error: "服务暂不可用" }, { status: 502 }) : Response.json({ csrf: "token", authenticated: true })));
  const client = new QueryClient();
  t.after(() => client.clear());
  const key = articleKey("abcdef");
  client.setQueryData(key, {});
  await assert.rejects(submitReaderAction("abcdef", action), (error: unknown) => {
    if (!(error instanceof ReaderError) || error.requiresPin) return false;
    reconcileArticleOnError(client, "abcdef", action, error);
    return true;
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(client.getQueryState(key)?.isInvalidated, true);
});
