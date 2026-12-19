import type { ReaderAiProvider } from "./ai-provider.ts";
import type { ReaderArticle, ResolvedHighlight } from "./data.ts";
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

type ReaderActionResponse = ReaderActionResult & { direct?: unknown };

async function readExplanationAction(response: Response, signal: AbortSignal | undefined, onText: (text: string) => void, action: ReaderAiAction): Promise<ReaderActionResponse> {
  let text = "";
  const result = response.headers.get("content-type")?.toLowerCase().startsWith(EXPLANATION_STREAM_TYPE)
    ? await readStreamLines(response, signal, line => {
        if (!line) return;
        const frame = JSON.parse(line) as ExplanationFrame<ReaderActionResult> | null;
        if (frame?.type === "delta" && typeof frame.delta === "string") {
          if (frame.delta) {
            text += frame.delta;
            onText(text);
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
    : await response.json<ReaderActionResponse>();
  checkAbort(signal);
  if (!text && result.explanation) onText(result.explanation);
  checkAbort(signal);
  return result;
}

export type ReaderAction = {
  type: "favorite" | "add-later" | "save-word" | "delete-word" | "highlight" | "relocate" | "delete" | ReaderAiAction;
  data: Record<string, string> & { provider?: ReaderAiProvider };
};

type SubmitOptions = {
  pin?: string;
  signal?: AbortSignal;
  article?: ReaderArticle;
  onText?: (text: string) => void;
};

export async function submitReaderAction(code: string, action: ReaderAction, { pin, signal, article, onText }: SubmitOptions = {}): Promise<ReaderActionResult> {
  checkAbort(signal);
  const endpoint = action.type === "favorite" || action.type === "add-later" ? action.type : "highlight";
  const path = `/read/${endpoint}/${encodeURIComponent(code)}`;
  const options = { cache: "no-store" as const, signal };
  const aiAction = isReaderAiAction(action.type) ? action.type : undefined;
  const requestDirect = aiAction !== undefined && action.data.provider === "openai";
  const directArticle = requestDirect ? article : undefined;
  if (requestDirect && !directArticle) throw new ReaderError("正文尚未加载，请稍后重试。", 503);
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
  if (requestDirect) body.set("direct", "1");
  else if (aiAction) body.delete("direct");
  const { direct, ...result } = await requestJson<ReaderActionResponse>(
    path,
    {
      ...options,
      method: "POST",
      body,
      ...(requestDirect ? { redirect: "error" } : {}),
    },
    "操作失败，请稍后重试。",
    aiAction && !requestDirect && onText ? response => readExplanationAction(response, signal, onText, aiAction) : undefined,
  );
  checkAbort(signal);
  if (!directArticle) return result;
  const { runDirectAi, DirectError } = await import("./ai.ts");
  try {
    return { ...result, ...(await runDirectAi(direct, directArticle, data, signal, onText)) };
  } catch (error) {
    if (isAbort(error) || error instanceof DirectError) throw error;
    throw new ReaderError("AI 请求失败，请重试。", 502);
  }
}
