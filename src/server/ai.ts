import { captureException } from "@sentry/core";
import { checkAbort, EXPLANATION_STREAM_TYPE, type ExplanationFrame } from "../reader/explanation-stream.ts";
import { aiRoutes, proxyAi, readerAiRequest } from "./ai-provider.ts";
import type { WorkerBindings } from "./bindings.ts";
import { saveHighlights } from "./highlights.ts";
import type { OpenApiCacheContext } from "./open-api.ts";
import { explainContext } from "./paragraphs.ts";
import { readerError } from "./responses.ts";
import { loadSelection, type SubmittedSelection } from "./selection.ts";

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
  data: URLSearchParams;
  desired: boolean;
  submitted: SubmittedSelection;
  db: D1Database;
  ctx?: OpenApiCacheContext;
};

export async function runReaderAi(request: Request, env: WorkerBindings, { data, desired, submitted, db, ctx }: AiOperation) {
  const save = data.get("save") === "1";
  const routes = aiRoutes(env, request.cf?.colo);
  const { quote, ranges } = submitted;
  if (!routes.length) throw readerError("解释暂不可用。", 503);
  checkAbort(request.signal);
  const selection = await loadSelection(env, submitted);
  const { excerpt, field } = selection;
  checkAbort(request.signal);
  const highlights = save ? await saveHighlights(db, selection, ctx) : undefined;
  const saved = highlights ? { highlights } : {};
  const contextMode = data.get("context") === "paragraph" ? "paragraph" : data.get("context") === "around" ? "around" : "";
  const context = contextMode ? explainContext(excerpt, field, ranges, contextMode) : "";
  const aiRequest = readerAiRequest(excerpt.title, context, quote);
  if (data.get("stream") === "1" && request.headers.get("Accept")?.includes("application/json")) {
    return streamExplanation(request.signal, async (signal, onDelta) => ({ ok: true, favorite: desired, ...(await proxyAi(routes, aiRequest, signal, onDelta)), ...saved }));
  }
  return { ...(await proxyAi(routes, aiRequest, request.signal)), ...saved };
}
