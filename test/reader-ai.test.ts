import assert from "node:assert/strict";
import test from "node:test";
import { parseStudyDetail } from "../src/reader/study-detail.ts";
import { aiRoutes, proxyAi, readerAiRequest } from "../src/server/ai-provider.ts";

const keys = { OPENAI_API_KEY: "official-key", AI302_API_KEY: "302-key" };
const routes = aiRoutes(keys);
const explain = readerAiRequest("explain", "译文标题", "段落", "选中文本");
const study = readerAiRequest("study", "译文标题", "", "Rain");
const detail = readerAiRequest("study", "译文标题", "上下文", "First sentence. Second sentence.", { sentence: "Second sentence.", focus: "Second" });
const signal = new AbortController().signal;
const output = (text: string) => Response.json({ output: [{ type: "message", content: [{ type: "output_text", text }] }] });
const event = (type: string, fields: object = {}) => `data: ${JSON.stringify({ type, ...fields })}\r\n\r\n`;
const sse = (body: BodyInit) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const delta = (text: string) => event("response.output_text.delta", { delta: text });
const unavailable = (error: unknown) => error instanceof Response && error.status === 502;
const timedOut = (error: unknown) => error instanceof Response && error.status === 504;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

test("only the Worker location and distinct configured keys determine service order", () => {
  const names = (env: Partial<typeof keys>, colo?: string) => aiRoutes(env, colo).map(route => route.name);
  assert.deepEqual(names(keys, "HKG"), ["302.AI", "OpenAI"]);
  assert.deepEqual(names(keys, "SEA"), ["OpenAI", "302.AI"]);
  assert.deepEqual(names(keys), ["OpenAI", "302.AI"]);
  assert.deepEqual(names({ ...keys, OPENAI_API_KEY: " " }), ["302.AI"]);
  assert.deepEqual(names({ ...keys, AI302_API_KEY: "" }, "HKG"), ["OpenAI"]);
  assert.deepEqual(names({ ...keys, AI302_API_KEY: " official-key " }), []);
  assert.deepEqual(names({}), []);
});

test("Worker posts only model input to the fixed OpenAI URL and returns safe Markdown", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => output("<script>alert(1)</script> **解释**"));
  const result = await proxyAi(aiRoutes(keys, "SEA"), explain, signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0]!.arguments;
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(init?.redirect, "manual");
  assert.equal(init?.method, "POST");
  const headers = new Headers(init?.headers);
  assert.equal(headers.get("Authorization"), "Bearer official-key");
  assert.equal(headers.get("Cookie"), null);
  const body = JSON.parse(String(init?.body));
  assert.equal(body.store, false);
  assert.equal(body.stream, undefined);
  assert.equal(body.input, "文章标题：译文标题\n上下文：\n段落\n\n解释一下：选中文本");
  assert.doesNotMatch(JSON.stringify(body), /key|evil.example/);
  assert.ok(result.markdown?.length);
  assert.doesNotMatch(JSON.stringify(result.markdown), /"tag":"script"/);
});

test("only recoverable failures send the same input once to an alternate provider", async t => {
  t.mock.method(console, "error", () => {});
  let failure: () => Response;
  const fetch = t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => (String(url).includes("openai.com") ? failure() : output("备用结果")));
  for (failure of [
    () => {
      throw new TypeError("network");
    },
    () => {
      throw new DOMException("timeout", "TimeoutError");
    },
    () => Response.json({ error: { code: "unsupported_country_region_territory" } }, { status: 403 }),
    () => Response.json({ err_code: -10014 }),
    () => Response.json({ err_code: -10014 }, { status: 404 }),
    () => Response.json({ error: { err_code: "-10014" } }, { status: 403 }),
    () => sse(event("error", { code: "rate_limit_exceeded" })),
    () => sse(event("response.failed", { response: { error: { code: "server_error" } } })),
    () => Response.json({ status: "failed", error: { code: "service_unavailable" } }),
    ...[408, 429, 500, 502, 503, 504].map(status => () => new Response(null, { status })),
  ]) {
    fetch.mock.resetCalls();
    assert.equal((await proxyAi(routes, explain, signal, () => assert.fail())).explanation, "备用结果");
    assert.equal(fetch.mock.callCount(), 2);
    const [first, next] = fetch.mock.calls.map(call => call.arguments);
    assert.equal(next[0], "https://api.302ai.cn/v1/responses");
    assert.equal(new Headers(next[1]?.headers).get("Authorization"), "Bearer 302-key");
    assert.equal(next[1]?.body, first[1]?.body);
  }
});

test("auth, quota, policy, redirects and client errors neither retry nor leak provider details", async t => {
  t.mock.method(console, "error", () => {});
  const secret = "official-key private selection";
  let response: Response;
  const fetch = t.mock.method(globalThis, "fetch", async () => response);
  for (response of [
    new Response(null, { status: 307, headers: { Location: "https://outside.example/" } }),
    ...(
      [
        [400, "invalid_request_error"],
        [401, "invalid_api_key"],
        [402, "billing_error"],
        [403, "access_denied"],
        [404, "unknown"],
        [429, "insufficient_quota"],
        [500, "content_filter"],
        [503, "safety_violation"],
        [429, "content_policy_violation"],
      ] as const
    ).map(([status, code]) => Response.json({ error: { code, message: secret } }, { status })),
    sse(event("error", { code: "insufficient_quota", message: secret })),
    sse(event("response.failed", { response: { error: { code: "content_filter", message: secret } } })),
    sse(event("response.refusal.delta", { delta: secret }) + event("error", { code: "server_error" })),
  ]) {
    fetch.mock.resetCalls();
    const error = await proxyAi(routes, explain, signal, () => assert.fail()).catch(error => error);
    assert.equal(error.status, 502);
    assert.doesNotMatch(await error.text(), /official-key|private selection|outside.example/);
    assert.equal(fetch.mock.callCount(), 1);
  }
});

test("a second network failure ends the request with a sanitized error", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("official-key 302-key");
  });
  const error = await proxyAi(routes, explain, signal).catch(error => error);
  assert.equal(error.status, 502);
  assert.deepEqual(await error.json(), { error: "无法连接 302.AI，请稍后重试。" });
  assert.equal(fetch.mock.callCount(), 2);
});

test("first-content deadline covers fetch, idle SSE, and stalled JSON including error bodies", { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stage of ["fetch", "stream", "json", "error"]) {
    let cancelled = false;
    const fetch = t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes("302ai.cn")) return output("备用结果");
      if (stage === "fetch") return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(event("response.created") + delta("") + event("response.reasoning_text.delta", { delta: "hidden" })));
        },
        cancel() {
          cancelled = true;
        },
      });
      return stage === "stream" ? sse(stream) : new Response(stream, { status: stage === "error" ? 503 : 200 });
    });
    const pending = proxyAi(routes, explain, signal, () => assert.fail());
    await turn();
    t.mock.timers.tick(14_999);
    assert.equal(fetch.mock.callCount(), 1);
    t.mock.timers.tick(1);
    assert.equal((await pending).explanation, "备用结果");
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(fetch.mock.calls[0]!.arguments[1]?.signal?.aborted, true);
    if (stage !== "fetch") assert.equal(cancelled, true);
    fetch.mock.restore();
  }
});

test("a stalled 403 body cannot authorize sending a prompt to a second provider", { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream(), { status: 403 }));
  const pending = proxyAi(routes, explain, signal);
  await turn();
  t.mock.timers.tick(15_000);
  await assert.rejects(pending, unavailable);
  assert.equal(fetch.mock.callCount(), 1);
});

test("one total deadline bounds both providers, while a lone provider keeps the full budget", { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => sse(new ReadableStream()));
  for (const [request, limit] of [
    [explain, 60_000],
    [study, 150_000],
    [detail, 60_000],
  ] as const) {
    for (const candidates of [routes, routes.slice(0, 1)]) {
      fetch.mock.resetCalls();
      const pending = proxyAi(candidates, request, signal, () => assert.fail());
      await turn();
      t.mock.timers.tick(15_000);
      await turn();
      assert.equal(fetch.mock.callCount(), candidates.length);
      t.mock.timers.tick(limit - 15_001);
      assert.equal(fetch.mock.calls.at(-1)!.arguments[1]?.signal?.aborted, false);
      t.mock.timers.tick(1);
      await assert.rejects(pending, timedOut);
      assert.equal(fetch.mock.callCount(), candidates.length);
    }
  }
});

test("dismissal before or after first content cancels the pending body and prevents fallback", async t => {
  for (const text of ["", "开头"]) {
    const controller = new AbortController();
    let cancelled = false;
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      sse(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode(delta(text)));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
    );
    const chunks: string[] = [];
    const pending = proxyAi(routes, explain, controller.signal, chunk => chunks.push(chunk));
    await turn();
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.deepEqual(chunks, text ? [text] : []);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(cancelled, true);
    fetch.mock.restore();
  }
});

test("split UTF-8 and multiline SSE yield only text and final Markdown", { timeout: 3000 }, async t => {
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      upstream = controller;
    },
  });
  t.mock.method(globalThis, "fetch", async () => sse(stream));
  const chunks: string[] = [];
  const pending = proxyAi(routes, explain, signal, text => chunks.push(text));
  upstream.enqueue(encoder.encode('data: {"type":"response.output_text.delta",\n'));
  const rest = encoder.encode('data: "delta":"解释😀"}\r\n\r\n');
  upstream.enqueue(rest.subarray(0, 17));
  upstream.enqueue(rest.subarray(17, rest.length - 1));
  upstream.enqueue(rest.subarray(rest.length - 1));
  await turn();
  assert.deepEqual(chunks, ["解释😀"]);
  upstream.enqueue(encoder.encode(event("response.reasoning_text.delta", { delta: "private reasoning" })));
  upstream.enqueue(encoder.encode(delta("结束")));
  upstream.enqueue(encoder.encode(event("response.completed", { response: await output("解释😀结束").json() })));
  const result = await pending;
  assert.deepEqual(chunks, ["解释😀", "结束"]);
  assert.equal(result.explanation, "解释😀结束");
  assert.ok(result.markdown?.length);
});

test("a streamed study can continue past the explanation deadline after its first text", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const header = '["en","这里说的是天气。",["雨。"]]\n';
  const entry = '[1,"Rain","/reɪn/","名词","雨。","Rain fell.","下雨了。","能数吗？","这里不可数。","rain",0,null]';
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    sse(
      new ReadableStream({
        start(controller) {
          upstream = controller;
        },
      }),
    ),
  );
  const chunks: string[] = [];
  const pending = proxyAi(routes, study, signal, text => chunks.push(text));
  upstream.enqueue(encoder.encode(delta(header)));
  await turn();
  assert.deepEqual(chunks, [header]);
  t.mock.timers.tick(60_001);
  assert.equal(fetch.mock.calls[0]!.arguments[1]?.signal?.aborted, false);
  upstream.enqueue(encoder.encode(delta(entry) + event("response.completed", { response: await output(header + entry).json() })));
  assert.deepEqual(await pending, { explanation: header + entry });
  assert.deepEqual(chunks, [header, entry]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("no retry after text, incomplete or malformed output, or malformed structured responses", async t => {
  let response: Response;
  const fetch = t.mock.method(globalThis, "fetch", async () => response);
  for (const body of [event("response.incomplete"), event("response.failed"), event("error"), 'data: {"type":false}\n\n', "data: invalid\n\n", "data: [DONE]\n\n", delta("开头"), delta("开头") + event("error", { code: "server_error" }), Uint8Array.of(0xf0)]) {
    response = sse(body);
    const chunks: string[] = [];
    await assert.rejects(
      proxyAi(routes, explain, signal, text => chunks.push(text)),
      unavailable,
    );
    assert.deepEqual(chunks, typeof body === "string" && body.startsWith(delta("开头")) ? ["开头"] : []);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.resetCalls();
  }
  for (const request of [study, detail]) {
    response = output('["One example only"]');
    await assert.rejects(proxyAi(routes, request, signal), unavailable);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.resetCalls();
  }
});
test("study detail requires four nonempty strings in a JSON array", () => {
  assert.deepEqual(parseStudyDetail('  [" Example. ","例句。","问题？","答案。"]  '), { example: "Example.", translation: "例句。", question: "问题？", answer: "答案。" });
  for (const invalid of ['["", "译文", "问题", "答案"]', '["词", "译文", "问题", "   "]', '["词", "译文", null, "答案"]', '["词", "译文", "问题"]', '["词", "译文", "问题", "答案", "多余"]', '{"example":"词","translation":"译文","question":"问题","answer":"答案"}', '```json\n["词","译文","问题","答案"]\n```']) {
    assert.equal(parseStudyDetail(invalid), undefined);
  }
});
