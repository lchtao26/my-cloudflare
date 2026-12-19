import { QueryClient } from "@tanstack/react-query";
import assert from "node:assert/strict";
import test from "node:test";
import { DirectError, runDirectAi, type ReaderDirectConfig } from "../src/reader/ai.ts";
import { readAiProvider, rememberAiProvider } from "../src/reader/ai-provider.ts";
import { submitReaderAction } from "../src/reader/submit-action.ts";
import { reconcileArticleOnError } from "../src/reader/reader-cache.ts";
import { articleQuery } from "../src/reader/queries.ts";
import { ReaderError } from "../src/reader/request.ts";
import type { ReaderArticle, ReaderParagraph } from "../src/reader/data.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";
import { parseStudyDetail } from "../src/reader/study-detail.ts";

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
const config: ReaderDirectConfig = { kind: "openai", apiKey: "official-key" };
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

test("direct explanation uses the fixed OpenAI endpoint, safe Markdown, and privacy request options", async t => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    count++;
    assert.equal(input, "https://api.openai.com/v1/responses");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.referrerPolicy, "no-referrer");
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer official-key");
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
  await runDirectAi({ ...config, origin: "https://evil.example" }, article, data);
  assert.equal(count, 2);
});

test("direct AI rejects retired original matching before contacting the provider", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => output("unused"));
  await assert.rejects(runDirectAi(config, article, { ...data, action: "original" }), error => error instanceof DirectError && error.status === 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test("OpenAI redirects never forward the prompt or credential", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "https://api.openai.com/v1/responses");
    assert.equal(init?.redirect, "error");
    return new Response(null, { status: 307, headers: { Location: "https://outside.example/" } });
  });
  await assert.rejects(runDirectAi(config, article, data), error => error instanceof DirectError && !String(error).includes("outside.example"));
  assert.equal(fetch.mock.callCount(), 1);
});

test("direct failures expose safe reasons for authentication, region, quota, rate, network and timeout", async t => {
  const secret = "official-key private selection";
  let status = 401;
  let code = secret;
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code, message: secret } }, { status }));
  for (const [failureStatus, failureCode, reason] of [
    [401, "invalid_api_key", /凭证无效/],
    [403, "unsupported_country_region_territory", /不支持当前地区/],
    [429, "insufficient_quota", /额度不足/],
    [429, "rate_limit_exceeded", /请求过于频繁/],
    [500, secret, /暂不可用/],
  ] as const) {
    status = failureStatus;
    code = failureCode;
    await assert.rejects(runDirectAi(config, article, data), error => error instanceof DirectError && error.status === status && reason.test(error.message) && !String(error).includes(secret));
  }
  assert.equal(fetch.mock.callCount(), 5);
  fetch.mock.mockImplementation(async () => {
    throw new TypeError(secret);
  });
  await assert.rejects(runDirectAi(config, article, data), error => error instanceof DirectError && /跨域访问限制/.test(error.message) && !String(error).includes(secret));
  assert.equal(fetch.mock.callCount(), 6);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  fetch.mock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
  const pending = runDirectAi(config, article, data);
  t.mock.timers.tick(60000);
  await assert.rejects(pending, /请求超时/);
  assert.equal(fetch.mock.callCount(), 7);
});

test("provider stream errors translate known codes without returning upstream text", async t => {
  const secret = "official-key private selection";
  const types = [event("response.failed", { response: { error: { code: "insufficient_quota", message: secret } } }), event("error", { code: "insufficient_quota", message: secret })];
  t.mock.method(globalThis, "fetch", async () => new Response(types.shift(), { headers: { "content-type": "text/event-stream" } }));
  for (const action of ["explain", "study"]) {
    await assert.rejects(
      runDirectAi(config, article, { ...data, action }, undefined, () => assert.fail("unexpected text")),
      error => error instanceof DirectError && /额度不足/.test(error.message) && !String(error).includes(secret),
    );
  }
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

test("submitReaderAction opts in per operation and returns no direct credential", async t => {
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    paths.push(String(input));
    if (input === "https://api.openai.com/v1/responses") return output("解释");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    assert.equal((init.body as URLSearchParams).get("direct"), "1");
    return Response.json({ direct: config });
  });
  const result = await submitReaderAction("abcdef", { type: "explain", data: { ...data, provider: "openai" } }, { article });
  assert.equal(result.explanation, "解释");
  assert.ok(!JSON.stringify(result).includes("official-key"));
  assert.equal(paths.length, 3);
});

test("OpenAI verifies the PIN and then contacts the selected endpoint once", async t => {
  let signedIn = false;
  let paid = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "https://api.openai.com/v1/responses") {
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer official-key");
      paid++;
      return output("解释");
    }
    assert.equal(input, "/read/highlight/abcdef");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: signedIn });
    const body = init.body as URLSearchParams;
    if (body.get("action") === "verify") {
      assert.equal(body.get("pin"), "012345");
      signedIn = true;
      return Response.json({ verified: true });
    }
    assert.equal(body.get("provider"), "openai");
    assert.equal(body.get("direct"), "1");
    assert.equal(body.get("pin"), null);
    assert.equal(body.get("stream"), "1");
    assert.equal(init.redirect, "error");
    return Response.json({ direct: config });
  });
  const explain = { type: "explain", data: { ...data, provider: "openai" } } as const;
  await assert.rejects(submitReaderAction("abcdef", explain, { article }), (error: unknown) => error instanceof ReaderError && error.requiresPin);
  assert.equal(paid, 0);
  const texts: string[] = [];
  const result = await submitReaderAction("abcdef", explain, { pin: "012345", article, onText: text => texts.push(text) });
  assert.equal(result.explanation, "解释");
  assert.deepEqual(texts, ["解释"]);
  assert.equal(paid, 1);
  assert.equal(fetch.mock.callCount(), 5);
});

test("missing or invalid OpenAI credentials end the action before any provider call", async t => {
  let direct: unknown;
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "/read/highlight/abcdef");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    assert.equal((init.body as URLSearchParams).get("direct"), "1");
    return Response.json({ direct, explanation: "unexpected worker explanation" });
  });
  for (const type of ["explain", "study"] as const) {
    for (const invalid of [undefined, { kind: "ai302", apiKey: "other-private-key" }, { kind: "openai", apiKey: " " }, { kind: "openai", apiKey: 42 }]) {
      direct = invalid;
      await assert.rejects(submitReaderAction("abcdef", { type, data: { ...data, provider: "openai" } }, { article, onText: () => assert.fail("unexpected text") }), error => error instanceof DirectError && error.status === 503 && !String(error).includes("private-key"));
    }
  }
  assert.equal(fetch.mock.callCount(), 16);
});

test("canceling an OpenAI action during the credential request never sends the prompt to a provider", async t => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "/read/highlight/abcdef");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    controller.abort();
    return Response.json({ direct: config });
  });
  const action = { type: "study", data: { ...data, provider: "openai" } } as const;
  await assert.rejects(submitReaderAction("abcdef", action, { signal: controller.signal, article }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 2);
});

test("provider 401 never opens the PIN flow and saved errors remain reconcilable", async t => {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "https://api.openai.com/v1/responses") return new Response(null, { status: 401 });
    return Response.json(init?.method ? { direct: config, highlights: [{ id: "saved" }] } : { csrf: "csrf", authenticated: true });
  });
  const client = new QueryClient();
  const key = articleQuery("abcdef", false, "all", 1).queryKey;
  client.setQueryData(key, article);
  const action = { type: "explain", data: { ...data, save: "1", provider: "openai" } } as const;
  await assert.rejects(submitReaderAction("abcdef", action, { article }), error => {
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
    assert.equal(input, "https://api.openai.com/v1/responses");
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
  const request = { type: "study", data: { field: "original", start: "0", end: "4", quote: "Rain", provider: "openai" } } as const;
  const pending = submitReaderAction("abcdef", request, { article: original, onText: received });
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

test("direct study detail posts only the chosen sentence and focus and returns validated JSON", async t => {
  const detail = '["Second thoughts are normal.","改变想法很正常。","这里的 Second 指什么？","它表示最初想法之后产生的想法。"]';
  const request = { type: "study", data: { field: "original", start: "0", end: "29", quote: "First sentence. Second sentence.", focus: "Second", sentence: "1", context: "paragraph", provider: "openai" } } as const;
  let responseText = detail;
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "/read/highlight/abcdef") {
      if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
      const form = init.body as URLSearchParams;
      for (const key of ["quote", "focus", "sentence"] as const) assert.equal(form.get(key), request.data[key]);
      assert.equal(form.get("action"), "study");
      assert.equal(form.get("direct"), "1");
      assert.equal(form.get("stream"), null);
      return Response.json({ direct: config });
    }
    assert.equal(input, "https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "gpt-5.4");
    assert.equal(body.store, false);
    assert.equal(body.stream, undefined);
    assert.equal(body.max_output_tokens, 800);
    assert.deepEqual(JSON.parse(body.input.split("\n").at(-1).slice("数据：".length)), { 原句: "Second sentence.", 目标: "Second" });
    assert.doesNotMatch(body.input, /First sentence|译文标题/);
    return output(responseText);
  });
  assert.deepEqual(await submitReaderAction("abcdef", request, { article }), { explanation: detail });
  assert.equal(fetch.mock.callCount(), 3);

  for (const changes of [{ focus: "First" }, { focus: "" }, { focus: " Second" }, { sentence: "" }, { sentence: "2" }, { sentence: "-1" }, { sentence: "01" }]) {
    await assert.rejects(runDirectAi(config, article, { ...request.data, action: "study", ...changes }), error => error instanceof DirectError && error.status === 400);
  }
  await assert.rejects(runDirectAi(config, article, { ...request.data, action: "study", quote: "First sentence. Second fragment." }), error => error instanceof DirectError && error.status === 409);
  assert.equal(fetch.mock.callCount(), 3);

  responseText = '["One example only"]';
  await assert.rejects(
    runDirectAi(config, article, { ...request.data, action: "study" }, undefined, () => assert.fail("unexpected detail stream")),
    error => error instanceof DirectError && error.status === 502,
  );
  assert.equal(fetch.mock.callCount(), 4);
});

test("study detail requires four nonempty strings in a JSON array", () => {
  assert.deepEqual(parseStudyDetail('  [" Example. ","例句。","问题？","答案。"]  '), { example: "Example.", translation: "例句。", question: "问题？", answer: "答案。" });
  for (const invalid of ['["", "译文", "问题", "答案"]', '["词", "译文", "问题", "   "]', '["词", "译文", null, "答案"]', '["词", "译文", "问题"]', '["词", "译文", "问题", "答案", "多余"]', '{"example":"词","translation":"译文","question":"问题","answer":"答案"}', '```json\n["词","译文","问题","答案"]\n```']) {
    assert.equal(parseStudyDetail(invalid), undefined);
  }
});

test("a blocked OpenAI request makes no 302 call until the reader switches providers", async t => {
  const providers: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === "https://api.openai.com/v1/responses") {
      providers.push("openai");
      throw new TypeError("CORS");
    }
    assert.equal(input, "/read/highlight/abcdef");
    if (!init?.method) return Response.json({ csrf: "csrf", authenticated: true });
    const body = init.body as URLSearchParams;
    if (body.get("provider") === "openai") {
      assert.equal(body.get("direct"), "1");
      return Response.json({ direct: config });
    }
    assert.equal(body.get("provider"), "ai302");
    assert.equal(body.get("direct"), null);
    assert.equal(new Headers(init.headers).get("Authorization"), null);
    providers.push("ai302");
    return Response.json({ explanation: "代理解释", direct: config });
  });
  const action = { type: "explain", data: { ...data, provider: "openai" } } as const;
  await assert.rejects(submitReaderAction("abcdef", action, { article }), /无法连接 OpenAI/);
  assert.deepEqual(providers, ["openai"]);
  const result = await submitReaderAction("abcdef", { ...action, data: { ...data, provider: "ai302", direct: "1" } }, { article });
  assert.deepEqual(result, { explanation: "代理解释" });
  assert.deepEqual(providers, ["openai", "ai302"]);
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
