import type { ResolvedHighlight } from "./data.ts";
import { ReaderError, requestJson, isAbort } from "./request.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { checkAbort, EXPLANATION_STREAM_TYPE, InvalidExplanationStream, isReaderAiAction, readStreamLines, type ExplanationFrame, type ReaderAiAction } from "./explanation-stream.ts";

export type ReaderActionResult = {
  favorite?: boolean;
  explanation?: string;
  markdown?: MarkdownNode[];
  highlight?: ResolvedHighlight;
  highlights?: ResolvedHighlight[];
  id?: string;
};

async function readExplanationAction(response: Response, signal: AbortSignal | undefined, onText: SubmitOptions["onText"], action: ReaderAiAction): Promise<ReaderActionResult> {
  let text = "";
  const result = response.headers.get("content-type")?.toLowerCase().startsWith(EXPLANATION_STREAM_TYPE)
    ? await readStreamLines(response, signal, line => {
        if (!line) return;
        const frame = JSON.parse(line) as ExplanationFrame<ReaderActionResult> | null;
        if (frame?.type === "delta" && typeof frame.delta === "string") {
          if (frame.delta) {
            text += frame.delta;
            onText?.(text);
          }
          return;
        }
        if (frame?.type === "result" && typeof frame.result?.explanation === "string") return frame.result;
        if (frame?.type === "error" && typeof frame.error === "string" && Number.isInteger(frame.status)) throw new ReaderError(frame.error, frame.status);
        throw new InvalidExplanationStream();
      }).catch(error => {
        if (error instanceof ReaderError || isAbort(error)) throw error;
        throw new ReaderError(action === "study" ? "学习连接已中断，请重试。" : "解释连接已中断，请重试。", 502);
      })
    : await response.json<ReaderActionResult>();
  checkAbort(signal);
  if (typeof result?.explanation !== "string" || !result.explanation.trim() || "direct" in result) throw new ReaderError("AI 请求失败，请重试。", 502);
  if (!text) onText?.(result.explanation);
  return result;
}

export type ReaderAction = {
  type: "favorite" | "add-later" | "save-word" | "delete-word" | "highlight" | "relocate" | "delete" | ReaderAiAction;
  data: Record<string, string>;
};

type SubmitOptions = {
  pin?: string;
  signal?: AbortSignal;
  onText?: (text: string) => void;
};

export async function submitReaderAction(code: string, action: ReaderAction, { pin, signal, onText }: SubmitOptions = {}): Promise<ReaderActionResult> {
  checkAbort(signal);
  const endpoint = action.type === "favorite" || action.type === "add-later" ? action.type : "highlight";
  const path = `/read/${endpoint}/${encodeURIComponent(code)}`;
  const aiAction = isReaderAiAction(action.type) ? action.type : undefined;
  const options = { cache: "no-store" as const, signal, ...(aiAction && { redirect: "error" as const }) };
  const { csrf, authenticated } = await requestJson<{ csrf: string; authenticated: boolean }>(path, options, "无法验证身份。");
  checkAbort(signal);
  if (!authenticated && !pin) throw new ReaderError("请输入 6 位密码。", 401, true);
  if (!authenticated && endpoint === "highlight") {
    // Establish the session before an AI or D1 action so service errors
    // leave the user authenticated for the next attempt.
    await requestJson(path, { ...options, method: "POST", body: new URLSearchParams({ csrf, action: "verify", pin: pin! }) }, "验证失败，请重试。");
  }
  checkAbort(signal);
  const data = endpoint === "highlight" ? { ...action.data, action: action.type } : action.data;
  const body = new URLSearchParams({ ...data, ...(aiAction && onText ? { stream: "1" } : {}), csrf, ...(pin && endpoint !== "highlight" ? { pin } : {}) });
  body.delete("provider");
  body.delete("fallback");
  body.delete("direct");
  const result = await requestJson<ReaderActionResult>(path, { ...options, method: "POST", body }, "操作失败，请稍后重试。", aiAction ? response => readExplanationAction(response, signal, onText, aiAction) : undefined);
  checkAbort(signal);
  return result;
}
