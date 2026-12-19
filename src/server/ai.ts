import { captureException } from "@sentry/core";
import { checkAbort, EXPLANATION_STREAM_TYPE, type ExplanationFrame, type ReaderAiAction } from "../reader/explanation-stream.ts";
import type { StudyDetailTarget } from "../reader/study-detail.ts";
import { studySentences } from "../reader/study.ts";
import { aiRoutes, proxyAi, readerAiRequest } from "./ai-provider.ts";
import type { WorkerBindings } from "./bindings.ts";
import { saveHighlights } from "./highlights.ts";
import type { OpenApiCacheContext } from "./open-api.ts";
import { explainContext } from "./paragraphs.ts";
import { readerError } from "./responses.ts";
import { loadSelection, type SubmittedSelection } from "./selection.ts";

function studyDetailTarget(quote: string, data: URLSearchParams): StudyDetailTarget | undefined {
  const focus = data.get("focus");
  const index = data.get("sentence");
  if (focus === null && index === null) return;
  if (!focus || focus !== focus.trim() || index === null || !/^(0|[1-9]\d{0,3})$/.test(index) || data.getAll("focus").length !== 1 || data.getAll("sentence").length !== 1) throw readerError("学习词条无效。", 400);
  const sentence = studySentences(quote)[Number(index)];
  if (!sentence || !sentence.includes(focus)) throw readerError("学习词条无效。", 400);
  return { sentence, focus };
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
  const routes = aiRoutes(env, request.cf?.colo);
  const { quote, ranges } = submitted;
  const detail = action === "study" ? studyDetailTarget(quote, data) : undefined;
  if (!routes.length) throw readerError(action === "study" ? "学习暂不可用。" : "解释暂不可用。", 503);
  checkAbort(request.signal);
  const selection = await loadSelection(env, submitted);
  const { excerpt, field } = selection;
  checkAbort(request.signal);
  const highlights = save ? await saveHighlights(db, selection, ctx) : undefined;
  const saved = highlights ? { highlights } : {};
  const contextMode = data.get("context") === "paragraph" ? "paragraph" : data.get("context") === "around" ? "around" : "";
  const context = !detail && contextMode ? explainContext(excerpt, field, ranges, contextMode) : "";
  const aiRequest = readerAiRequest(action, excerpt.title, context, quote, detail);
  if (!detail && data.get("stream") === "1" && request.headers.get("Accept")?.includes("application/json")) {
    return streamExplanation(request.signal, async (signal, onDelta) => ({ ok: true, favorite: desired, ...(await proxyAi(routes, aiRequest, signal, onDelta)), ...saved }));
  }
  return { ...(await proxyAi(routes, aiRequest, request.signal)), ...saved };
}
