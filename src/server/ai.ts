import { captureException, logger } from "@sentry/core";
import { isReaderAiProvider, type ReaderAiProvider } from "../reader/ai-provider.ts";
import { DirectError, readAiResult, readerAiRequest, readProviderError, studyDetailTarget, type ReaderAiRequest, type ReaderDirectConfig } from "../reader/ai.ts";
import { checkAbort, EXPLANATION_STREAM_TYPE, InvalidExplanationStream, type ExplanationFrame, type ReaderAiAction } from "../reader/explanation-stream.ts";
import { isReadAuthorized } from "../reader/favorite.ts";
import type { WorkerBindings } from "./bindings.ts";
import { saveHighlights } from "./highlights.ts";
import type { OpenApiCacheContext } from "./open-api.ts";
import { explainContext } from "./paragraphs.ts";
import { readerError } from "./responses.ts";
import { loadSelection, type SubmittedSelection } from "./selection.ts";

const AI302_DOMESTIC = "https://api.302ai.cn";
const AI302_GLOBAL = "https://api.302.ai";

type ReaderProxy = { origin: typeof AI302_DOMESTIC | typeof AI302_GLOBAL; apiKey: string };
type ReaderAiRoute = { kind: "proxy"; config: ReaderProxy } | { kind: "direct"; config: ReaderDirectConfig };

function readerAiRoute(env: WorkerBindings, provider: ReaderAiProvider | null, wantsDirect: boolean): ReaderAiRoute | undefined {
  const openaiKey = env.OPENAI_API_KEY?.trim();
  const ai302Key = env.AI302_API_KEY?.trim();
  if (ai302Key === openaiKey) return;
  if (provider === "openai") {
    if (wantsDirect && openaiKey) return { kind: "direct", config: { kind: "openai", apiKey: openaiKey } };
  } else if (ai302Key) {
    return { kind: "proxy", config: { origin: provider === "ai302" ? AI302_DOMESTIC : AI302_GLOBAL, apiKey: ai302Key } };
  }
}

async function proxyAi(proxy: ReaderProxy, request: ReaderAiRequest, signal: AbortSignal, onDelta?: (delta: string) => void) {
  const timeout = AbortSignal.timeout(request.timeout);
  const upstreamSignal = AbortSignal.any([signal, timeout]);
  try {
    checkAbort(signal);
    const response = await fetch(proxy.origin + "/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${proxy.apiKey}`, "Content-Type": "application/json", "User-Agent": "Reader/1.0", Accept: onDelta ? "text/event-stream" : "application/json" },
      body: JSON.stringify(onDelta ? { ...request.body, stream: true } : request.body),
      signal: upstreamSignal,
      redirect: "manual",
    });
    if (!response.ok) {
      const failure = await readProviderError(response, upstreamSignal, `${request.label}服务暂不可用，请稍后再试。`);
      const metadata = { status: failure.status, reason: failure.message };
      logger.error("Explanation API request failed", metadata);
      console.error("Explanation API request failed", metadata);
      throw failure;
    }
    return await readAiResult(response, request, upstreamSignal, onDelta);
  } catch (error) {
    checkAbort(signal);
    if (timeout.aborted || (error instanceof Error && error.name === "TimeoutError")) throw readerError(`${request.label}超时，请重试。`, 504);
    if (error instanceof DirectError) throw readerError(error.message, error.status === 408 || error.status === 504 ? 504 : 502);
    if (error instanceof InvalidExplanationStream || error instanceof SyntaxError) throw readerError(`未能生成完整${request.resultLabel}，请稍后再试。`, 502);
    throw readerError("无法连接 302.AI，请稍后重试。", 502);
  }
}

function streamExplanation<T>(requestSignal: AbortSignal, run: (signal: AbortSignal, onDelta: (delta: string) => void) => Promise<T>): Response {
  const canceled = new AbortController();
  const signal = AbortSignal.any([requestSignal, canceled.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (frame: ExplanationFrame<T>) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(frame) + "\n"));
      };
      try {
        const result = await run(signal, delta => send({ type: "delta", delta }));
        send({ type: "result", result });
      } catch (error) {
        if (!signal.aborted) {
          let message = "请求失败，请稍后再试。";
          let status = 502;
          if (error instanceof Response) {
            status = error.status;
            const body = await error.json<{ error?: string }>().catch(() => null);
            if (typeof body?.error === "string" && body.error) message = body.error;
          }
          if (status >= 500) captureException(new Error(`Explanation operation returned ${status}`));
          send({ type: "error", error: message, status });
        }
      } finally {
        if (!canceled.signal.aborted) controller.close();
      }
    },
    cancel() {
      canceled.abort();
    },
  });
  return new Response(stream, { headers: { "Content-Type": `${EXPLANATION_STREAM_TYPE}; charset=utf-8`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

type AiOperation = {
  action: ReaderAiAction;
  data: URLSearchParams;
  desired: boolean;
  submitted: SubmittedSelection;
  db: D1Database;
  ctx?: OpenApiCacheContext;
};

export async function runReaderAi(request: Request, env: WorkerBindings, { action, data, desired, submitted, db, ctx }: AiOperation) {
  const save = action === "explain" && data.get("save") === "1";
  const provider = data.get("provider");
  if ((provider !== null && !isReaderAiProvider(provider)) || data.getAll("provider").length > 1) throw readerError("AI 服务无效。", 400);
  const wantsDirect = data.get("direct") === "1" && data.getAll("direct").length === 1;
  if (provider === "openai") {
    if (!wantsDirect) throw readerError("OpenAI 需要直连，请刷新页面后重试。", 409);
    if (!request.headers.get("Accept")?.includes("application/json") || !(await isReadAuthorized(request, env))) throw readerError("请先登录。", 401);
  }
  const { quote, ranges } = submitted;
  let detail: ReturnType<typeof studyDetailTarget>;
  if (action === "study") {
    try {
      detail = studyDetailTarget(quote, data);
    } catch (error) {
      if (error instanceof DirectError) throw readerError(error.message, error.status);
      throw error;
    }
  }
  const aiRoute = readerAiRoute(env, provider, wantsDirect);
  if (aiRoute?.kind === "direct") {
    checkAbort(request.signal);
    if (!save) return { direct: aiRoute.config };
  }
  if (provider === "openai" && !aiRoute) throw readerError("OpenAI 直连配置不可用，请联系管理员。", 503);
  const selection = await loadSelection(env, submitted);
  const { excerpt, field } = selection;
  if (!aiRoute) throw readerError(action === "study" ? "学习暂不可用。" : "解释暂不可用。", 503);
  checkAbort(request.signal);
  const highlights = save ? await saveHighlights(db, selection, ctx) : undefined;
  const saved = highlights ? { highlights } : {};
  if (aiRoute.kind === "direct") {
    checkAbort(request.signal);
    return { direct: aiRoute.config, ...saved };
  }
  const contextMode = data.get("context") === "paragraph" ? "paragraph" : data.get("context") === "around" ? "around" : "";
  const context = !detail && contextMode ? explainContext(excerpt, field, ranges, contextMode) : "";
  const aiRequest = readerAiRequest(action, excerpt.title, context, quote, detail);
  if (!detail && data.get("stream") === "1" && request.headers.get("Accept")?.includes("application/json")) {
    return streamExplanation(request.signal, async (signal, onDelta) => ({ ok: true, favorite: desired, ...(await proxyAi(aiRoute.config, aiRequest, signal, onDelta)), ...saved }));
  }
  return { ...(await proxyAi(aiRoute.config, aiRequest, request.signal)), ...saved };
}
