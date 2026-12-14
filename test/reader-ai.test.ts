import { QueryClient } from "@tanstack/react-query";
import assert from "node:assert/strict";
import test from "node:test";
import { DirectError, runDirectAi, type ReaderDirectConfig } from "../src/reader/ai.ts";
import { readAiProvider, rememberAiProvider } from "../src/reader/ai-provider.ts";
import { DirectConnectionError, performAction, reconcileArticleOnError, articleQuery, ReaderError } from "../src/reader/queries.ts";
import type { ReaderArticle, ReaderParagraph } from "../src/reader/data.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";

function paragraph(quote: string, start = 0): ReaderParagraph {
  return { quote, start, end: start + canonicalText(quote).length, parts: [{ text: quote }] };
}
const article: ReaderArticle = {
  item: { code: "abcdef", title: "译文标题", titleLang: "zh-CN", source: "", author: "" },
  lang: "zh-CN",
  originalLang: "en",
  originalTitle: "Original title",
  originalUrl: null,
  publisher: "",
  chapter: "",
  date: "",
  field: "translation",
  body: [paragraph("选中文本")],
  original: [paragraph("First sentence. Second sentence.")],
  terms: [],
  actions: { favorite: false, notionUrl: "", highlightsEnabled: true, highlights: [], unlocatedHighlights: [] },
};
const config: ReaderDirectConfig = { kind: "ai302", proxyAvailable: true, origin: "https://api.302ai.cn", apiKey: "dedicated-key" };
const data = { action: "explain", field: "translation", start: "0", end: "4", quote: "选中文本" };
const output = (text: string) => Response.json({ output: [{ type: "message", content: [{ type: "output_text", text }] }] });
const event = (type: string, fields: object = {}) => `data: ${JSON.stringify({ type, ...fields })}\r\n\r\n`;

test("the device preference defaults to 302 and survives blocked storage in the tab", t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved: string | null = null;
  let readable = true;
  let writable = true;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      if (!readable) throw new Error("Storage blocked");
      return {
        getItem: () => saved,
        setItem(_key: string, value: string) {
          if (!writable) throw new Error("Quota exceeded");
          saved = value;
        },
      };
    },
  });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  assert.equal(readAiProvider(), "ai302");
  rememberAiProvider("openai");
  assert.equal(saved, "openai");
  readable = false;
  assert.equal(readAiProvider(), "openai");
  readable = true;
  writable = false;
  rememberAiProvider("ai302");
  assert.equal(saved, "openai");
  assert.equal(readAiProvider(), "ai302");
});

test("direct explanation uses an allowlisted origin, safe Markdown, and privacy request options", async t => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    count++;
    assert.equal(input, "https://api.302ai.cn/v1/responses");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.referrerPolicy, "no-referrer");
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer dedicated-key");
    const body = JSON.parse(init?.body as string);
    assert.equal(body.store, false);
    assert.equal(body.stream, undefined);
    assert.match(body.input, /文章标题：译文标题/);
    return output("<script>alert(1)</script> **解释**");
  });
  const result = await runDirectAi(config, article, data);
  assert.ok("markdown" in result && result.markdown);
  assert.ok(!JSON.stringify(result.markdown).includes('"tag":"script"'));
  assert.equal(count, 1);
  await assert.rejects(runDirectAi({ ...config, origin: "https://evil.example" } as unknown as unknown as ReaderDirectConfig, article, data), /配置无效/);
  assert.equal(count, 1, "invalid origins never receive the key");
});

test("direct AI rejects retired original matching before contacting the provider", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => output("unused"));
  await assert.rejects(runDirectAi(config, article, { ...data, action: "original" }), error => error instanceof DirectError && error.status === 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test("direct failures distinguish provider authentication, network and timeout and never retry", async t => {
  let calls = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(null, { status: 401 });
  });
  await assert.rejects(runDirectAi(config, article, data), /直连凭证无效/);
  assert.equal(calls, 1);
  fetch.mock.mockImplementation(async () => {
    calls++;
    throw new TypeError("CORS blocked");
  });
  await assert.rejects(runDirectAi(config, article, data), /跨域访问限制/);
  assert.equal(calls, 2);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  fetch.mock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
  const pending = runDirectAi(config, article, data);
  t.mock.timers.tick(60000);
  await assert.rejects(pending, /请求超时/);
});

test("dismiss aborts a direct explanation", async t => {
  const controller = new AbortController();
  let upstream: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    upstream = init?.signal ?? undefined;
    return new Promise((_resolve, reject) => upstream?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
  });
  const pending = runDirectAi(config, article, data, controller.signal);
  controller.abort();
  assert.equal(upstream?.aborted, true);
  await assert.rejects(pending, { name: "AbortError" });
});

test("direct selection limits reject invalid input before a paid request", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => output("unused"));
  for (const request of [
    { ...data, quote: "选错文本" },
    { ...data, end: "1501", quote: "甲".repeat(1501) },
    {
      ...data,
      ranges: JSON.stringify([
        { start: 0, end: 1, quote: "选" },
        { start: 1, end: 2, quote: "中" },
      ]),
    },
  ])
    await assert.rejects(runDirectAi(config, article, request));
  assert.equal(fetch.mock.callCount(), 0);
});

test("performAction opts in per operation and returns no direct credential", async t => {
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    paths.push(String(input));
    if (String(input).includes("api.302ai.cn")) return output("解释");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    assert.equal((init.body as URLSearchParams).get("direct"), "1");
    return Response.json({ direct: config });
  });
  const result = await performAction("abcdef", { type: "explain", data }, undefined, undefined, article);
  assert.equal(result.explanation, "解释");
  assert.ok(!JSON.stringify(result).includes("dedicated-key"));
  assert.equal(paths.length, 3);
});

test("OpenAI actions use the Worker through PIN verification and never process a direct response", async t => {
  let signedIn = false;
  let sent = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "/read/highlight/abcdef");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: signedIn });
    const body = init.body as URLSearchParams;
    if (body.get("action") === "verify") {
      assert.equal(body.get("pin"), "012345");
      signedIn = true;
      return Response.json({ verified: true });
    }
    assert.equal(body.get("provider"), "openai");
    assert.equal(body.get("direct"), null);
    assert.equal(body.get("pin"), null);
    assert.equal(body.get("stream"), "1");
    sent++;
    if (body.get("action") === "study") return Response.json({ error: "学习暂不可用。" }, { status: 503 });
    return Response.json({ explanation: "解释", direct: config });
  });
  const explain = { type: "explain", data: { ...data, provider: "openai", direct: "1" } } as const;
  await assert.rejects(performAction("abcdef", explain, undefined, undefined, article), (error: unknown) => error instanceof ReaderError && error.requiresPin);
  assert.equal(sent, 0);
  const result = await performAction("abcdef", explain, "012345", undefined, article, () => {});
  assert.deepEqual(result, { explanation: "解释" });
  const study = { type: "study", data: { ...data, provider: "openai" } } as const;
  await assert.rejects(
    performAction("abcdef", study, undefined, undefined, article, () => {}),
    (error: unknown) => error instanceof ReaderError && error.status === 503,
  );
  assert.equal(sent, 2);
  assert.equal(fetch.mock.callCount(), 6);
});

test("provider 401 never opens the PIN flow and saved errors remain reconcilable", async t => {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("api.302ai.cn")) return new Response(null, { status: 401 });
    return Response.json(init?.method ? { direct: config, highlights: [{ id: "saved" }] } : { csrf: "csrf", authenticated: true });
  });
  const client = new QueryClient();
  const key = articleQuery("abcdef", false, "all", 1).queryKey;
  client.setQueryData(key, article);
  const action = { type: "explain", data: { ...data, save: "1" } } as const;
  await assert.rejects(performAction("abcdef", action, undefined, undefined, article), error => {
    if (!(error instanceof DirectError) || error.status !== 401) return false;
    reconcileArticleOnError(client, "abcdef", action, error);
    return true;
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(client.getQueryState(key)?.isInvalidated, true);
  client.clear();
});

test("direct explanation accepts a selection in the original field", async t => {
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    assert.match(body.input, /解释一下：Second sentence\.$/);
    return output("解释");
  });
  const result = await runDirectAi(config, article, { action: "explain", field: "original", start: "14", end: "29", quote: "Second sentence." });
  assert.equal(result.explanation, "解释");
});

test("study streams the selected original text past the explanation deadline and returns a lesson without Markdown", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const original = { ...article, original: [paragraph("Rain")] };
  const header = '["en","这里说的是天气。",["雨。"]]\n';
  const entry = '[1,"Rain","/reɪn/","名词","雨。","Rain fell.","下雨了。","能数吗？","这里不可数。","rain",0,null]';
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | null | undefined;
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "/read/highlight/abcdef") {
      if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
      assert.equal((init.body as URLSearchParams).get("action"), "study");
      assert.equal((init.body as URLSearchParams).get("direct"), "1");
      assert.equal((init.body as URLSearchParams).get("stream"), "1");
      return Response.json({ direct: config });
    }
    assert.equal(input, "https://api.302ai.cn/v1/responses");
    const body = JSON.parse(String(init?.body));
    assert.match(body.input, /"选文":\["Rain"\]/);
    assert.equal(body.stream, true);
    signal = init?.signal;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          upstream = controller;
          controller.enqueue(encoder.encode(event("response.output_text.delta", { delta: header })));
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  });
  let received!: (text: string) => void;
  const first = new Promise<string>(resolve => {
    received = resolve;
  });
  const request = { type: "study", data: { field: "original", start: "0", end: "4", quote: "Rain" } } as const;
  const pending = performAction("abcdef", request, undefined, undefined, original, received);
  assert.equal(await first, header);
  t.mock.timers.tick(60_001);
  assert.equal(signal?.aborted, false);
  upstream.enqueue(encoder.encode(event("response.output_text.delta", { delta: entry })));
  upstream.enqueue(encoder.encode(event("response.completed", { response: { output: [{ type: "message", content: [{ type: "output_text", text: header + entry }] }] } })));
  assert.deepEqual(await pending, { explanation: header + entry });
  assert.equal(fetch.mock.callCount(), 3);
});

test("study times out after 150 seconds and rejects a malformed completed lesson", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal: AbortSignal | null | undefined;
  const fetch = t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    signal = init?.signal;
    return new Promise<Response>((_resolve, reject) => signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
  });
  const request = { ...data, action: "study" };
  const pending = runDirectAi(config, article, request);
  t.mock.timers.tick(149_999);
  assert.equal(signal?.aborted, false);
  t.mock.timers.tick(1);
  await assert.rejects(pending, error => error instanceof DirectError && error.status === 504);
  fetch.mock.mockImplementation(async () => output("仅一段普通解释"));
  await assert.rejects(runDirectAi(config, article, request), error => error instanceof DirectError && error.status === 502);
  assert.equal(fetch.mock.callCount(), 2);
});

test("a blocked response offers an explicit proxy retry without automatic replay", async t => {
  let direct = 0,
    proxy = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    if (String(input).startsWith("https://")) {
      direct++;
      throw new TypeError("CORS");
    }
    const body = init.body as URLSearchParams;
    assert.equal(body.get("provider"), "ai302");
    if (body.get("direct") === "1") return Response.json({ direct: config });
    proxy++;
    return Response.json({ explanation: "代理解释" });
  });
  const action = { type: "explain", data: { ...data, provider: "ai302" } } as const;
  await assert.rejects(performAction("abcdef", action, undefined, undefined, article), DirectConnectionError);
  assert.deepEqual([direct, proxy], [1, 0]);
  const result = await performAction("abcdef", { ...action, viaProxy: true }, undefined, undefined, article);
  assert.equal(result.explanation, "代理解释");
  assert.deepEqual([direct, proxy], [1, 1]);
});

test("direct explanation reports cumulative text before completion with split UTF-8 SSE", { timeout: 3000 }, async t => {
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      upstream = controller;
    },
  });
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  });
  const chunks: string[] = [];
  let report!: () => void;
  const first = new Promise<void>(resolve => {
    report = resolve;
  });
  const pending = runDirectAi(config, article, data, undefined, text => {
    chunks.push(text);
    report();
  });
  const prefix = encoder.encode('data: {"type":"response.output_text.delta",\n');
  const rest = encoder.encode('data: "delta":"解释😀"}\r\n\r\n');
  upstream.enqueue(prefix);
  upstream.enqueue(rest.subarray(0, 17));
  upstream.enqueue(rest.subarray(17, rest.length - 1));
  upstream.enqueue(rest.subarray(rest.length - 1));
  await first;
  assert.deepEqual(chunks, ["解释😀"]);
  upstream.enqueue(encoder.encode(event("response.reasoning_text.delta", { delta: "private reasoning" })));
  upstream.enqueue(encoder.encode(event("response.output_text.delta", { delta: "结束" })));
  upstream.enqueue(encoder.encode(event("response.completed", { response: await output("解释😀结束").json() })));
  const result = await pending;
  assert.deepEqual(chunks, ["解释😀", "解释😀结束"]);
  assert.equal(result.explanation, "解释😀结束");
  assert.ok(result.markdown?.length);
});

test("direct streamed explanations cancel pending body reads on dismissal or timeout", { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(event("response.output_text.delta", { delta: "开头" })));
      },
      cancel() {
        cancelled++;
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  });
  for (const timeout of [false, true]) {
    const controller = new AbortController();
    const pending = runDirectAi(config, article, data, controller.signal, () => {
      if (timeout) t.mock.timers.tick(60000);
      else controller.abort();
    });
    if (timeout) await assert.rejects(pending, error => error instanceof DirectError && error.status === 504);
    else await assert.rejects(pending, { name: "AbortError" });
  }
  assert.equal(cancelled, 2);
});

test("direct streaming accepts JSON fallback and rejects unfinished or malformed SSE without retry", async t => {
  let body: string | Uint8Array<ArrayBuffer> = "";
  const fetch = t.mock.method(globalThis, "fetch", async () => (body ? new Response(body, { headers: { "content-type": "text/event-stream" } }) : output("最终解释")));
  const chunks: string[] = [];
  const result = await runDirectAi(config, article, data, undefined, text => chunks.push(text));
  assert.equal(result.explanation, "最终解释");
  assert.deepEqual(chunks, ["最终解释"]);
  for (const failure of [event("response.incomplete"), event("response.failed"), event("error"), 'data: {"type":false}\n\n', "data: invalid\n\n", "data: [DONE]\n\n", event("response.output_text.delta", { delta: "开头" }), Uint8Array.of(0xf0)]) {
    body = failure;
    await assert.rejects(
      runDirectAi(config, article, data, undefined, () => {}),
      error => error instanceof DirectError && error.status === 502,
    );
  }
  assert.equal(fetch.mock.callCount(), 9);
});
