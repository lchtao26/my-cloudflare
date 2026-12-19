import type { ReaderArticle, ReaderParagraph } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { explanationMarkdown, type MarkdownNode } from "./explanation-markdown.ts";
import { checkAbort, InvalidExplanationStream, isReaderAiAction, readStreamLines, type ReaderAiAction } from "./explanation-stream.ts";
import { parseStudyDetail, studyDetailBody, type StudyDetailTarget } from "./study-detail.ts";
import { completeStudy, studyBody, studySentences } from "./study.ts";

export type ReaderDirectConfig = { kind: "openai"; apiKey: string };
type Range = { start: number; end: number; quote: string };
type ProviderFailure = { code?: unknown; type?: unknown; err_code?: unknown };
type ResponsesResult = { status?: string; error?: ProviderFailure; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };

function providerFailureMessage(failure: ProviderFailure | undefined, status?: number): string | undefined {
  const codes = [failure?.code, failure?.type, failure?.err_code];
  if (codes.includes("unsupported_country_region_territory")) return "AI 服务不支持当前地区。";
  if (status === 402 || codes.some(code => typeof code === "string" && /^(insufficient_(quota|balance)|billing_error|credit_balance_exhausted|(organization|project|api_key)_spend_limit_exceeded|organization_usage_limit_exceeded)$/.test(code))) {
    return "AI 服务额度不足，请联系管理员。";
  }
  if (status === 429 || codes.includes("rate_limit_error") || codes.includes("rate_limit_exceeded") || codes.includes("slow_down")) return "AI 请求过于频繁，请稍后重试。";
  if (status === 401 || codes.includes("invalid_api_key") || codes.includes("authentication_error")) return "AI 服务的凭证无效，请联系管理员。";
  if (status === 403) return "AI 服务拒绝访问，请联系管理员。";
  if (status === 408 || status === 504) return "AI 请求超时，请重试。";
}

export async function readProviderError(response: Response, signal: AbortSignal, fallback: string): Promise<DirectError> {
  const error = (await response.json().catch(error => {
    if (error instanceof Error && error.name === "TimeoutError") throw error;
    return null;
  })) as { error?: ProviderFailure } | null;
  checkAbort(signal);
  return new DirectError(providerFailureMessage(error?.error, response.status) || fallback, response.status);
}

function explainBody(title: string, context: string, quote: string) {
  return { model: "gpt-6-luna", store: false, reasoning: { effort: "low" }, max_output_tokens: 1500, input: `文章标题：${title}${context ? `\n上下文：\n${context}` : ""}\n\n解释一下：${quote}` };
}

function outputText(result: ResponsesResult | null): string {
  if (!Array.isArray(result?.output)) return "";
  return result.output
    .flatMap(item => (item?.type === "message" && Array.isArray(item.content) ? item.content : []))
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text)
    .join("\n")
    .trim();
}

async function readAiText(response: Response, signal?: AbortSignal, onDelta?: (delta: string) => void) {
  let result: ResponsesResult | null;
  if (onDelta && response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")) {
    let data: string[] = [];
    result = await readStreamLines(response, signal, line => {
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      if (line !== "" || data.length === 0) return;
      const payload = data.join("\n");
      data = [];
      if (payload === "[DONE]") throw new InvalidExplanationStream();
      const event = JSON.parse(payload) as (ProviderFailure & { type?: string; delta?: string; response?: ResponsesResult }) | null;
      if (typeof event?.type !== "string") throw new InvalidExplanationStream();
      switch (event.type) {
        case "response.output_text.delta":
          if (typeof event.delta !== "string") throw new InvalidExplanationStream();
          if (event.delta) onDelta(event.delta);
          break;
        case "response.completed":
          return event.response ?? null;
        case "response.failed":
        case "error": {
          const message = providerFailureMessage(event.response?.error || event);
          if (message) throw new DirectError(message, 502);
          throw new InvalidExplanationStream();
        }
        case "response.incomplete":
          throw new InvalidExplanationStream();
      }
    });
  } else {
    result = (await response.json()) as ResponsesResult | null;
  }
  checkAbort(signal);
  const failure = providerFailureMessage(result?.error);
  if (failure) throw new DirectError(failure, 502);
  const explanation = outputText(result);
  if (!explanation || (result?.status !== undefined && result.status !== "completed")) throw new InvalidExplanationStream();
  return explanation;
}

export function readerAiRequest(type: ReaderAiAction, title: string, context: string, quote: string, detail?: StudyDetailTarget) {
  if (type === "study" && detail) return { type: "study-detail" as const, body: studyDetailBody(detail), label: "单词详解", resultLabel: "单词详解", timeout: 60_000 };
  return type === "study" ? { type, quote, body: studyBody(title, context, quote), label: "学习", resultLabel: "学习内容", timeout: 150_000 } : { type, body: explainBody(title, context, quote), label: "解释", resultLabel: "解释", timeout: 60_000 };
}

export type ReaderAiRequest = ReturnType<typeof readerAiRequest>;

export async function readAiResult(response: Response, request: ReaderAiRequest, signal?: AbortSignal, onDelta?: (delta: string) => void): Promise<{ explanation: string; markdown?: MarkdownNode[] }> {
  const explanation = await readAiText(response, signal, onDelta);
  if (request.type === "explain") return { explanation, markdown: explanationMarkdown(explanation) };
  const complete = request.type === "study-detail" ? parseStudyDetail(explanation) : completeStudy(request.quote, explanation);
  if (!complete) throw new InvalidExplanationStream();
  return { explanation };
}

export class DirectError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

export function studyDetailTarget(quote: string, data: URLSearchParams): StudyDetailTarget | undefined {
  const focus = data.get("focus");
  const index = data.get("sentence");
  if (focus === null && index === null) return;
  if (!focus || focus !== focus.trim() || index === null || !/^(0|[1-9]\d{0,3})$/.test(index) || data.getAll("focus").length !== 1 || data.getAll("sentence").length !== 1) throw new DirectError("学习词条无效。", 400);
  const sentence = studySentences(quote)[Number(index)];
  if (!sentence || !sentence.includes(focus)) throw new DirectError("学习词条无效。", 400);
  return { sentence, focus };
}

async function directAi(config: ReaderDirectConfig, request: ReaderAiRequest, signal?: AbortSignal, onText?: (text: string) => void) {
  checkAbort(signal);
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, request.timeout);
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(onText ? { ...request.body, stream: true } : request.body),
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    checkAbort(signal);
    if (response.redirected) throw new DirectError("OpenAI 返回了意外的重定向，请稍后重试。", 502);
    if (!response.ok) throw await readProviderError(response, controller.signal, "OpenAI 服务暂不可用，请稍后再试。");
    let text = "";
    const result = await readAiResult(
      response,
      request,
      controller.signal,
      onText &&
        (delta => {
          text += delta;
          onText(text);
        }),
    );
    checkAbort(signal);
    if (onText && !text) onText(result.explanation);
    checkAbort(signal);
    return result;
  } catch (error) {
    checkAbort(signal);
    if (timedOut || (error instanceof Error && error.name === "TimeoutError")) throw new DirectError("AI 请求超时，请重试。", 504);
    if (error instanceof DirectError) throw error;
    if (error instanceof InvalidExplanationStream) throw new DirectError(`未能生成完整${request.resultLabel}，请稍后再试。`, 502);
    if (error instanceof SyntaxError) throw new DirectError("AI 服务返回的数据无效，请稍后重试。", 502);
    throw new DirectError("无法连接 OpenAI，请检查网络或浏览器的跨域访问限制后重试。");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export function selectionRanges(data: URLSearchParams): Range[] {
  const rangesJson = data.get("ranges");
  let ranges: Range[];
  if (rangesJson !== null) {
    try {
      ranges = JSON.parse(rangesJson);
    } catch {
      throw new DirectError("选区无效。", 400);
    }
    if (!Array.isArray(ranges) || !ranges.length || ranges.length > 1500) throw new DirectError("选区无效。", 400);
  } else {
    const start = data.get("start") || "";
    const end = data.get("end") || "";
    if (!/^(0|[1-9]\d{0,8})$/.test(start) || !/^(0|[1-9]\d{0,8})$/.test(end)) throw new DirectError("选区无效。", 400);
    ranges = [{ start: Number(start), end: Number(end), quote: data.get("quote") || "" }];
  }
  let previousEnd = 0,
    selectedLength = 0;
  for (const [index, range] of ranges.entries()) {
    if (!range || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || typeof range.quote !== "string" || range.end <= range.start || range.end > 999999999 || (index === 0 ? range.start < previousEnd : range.start <= previousEnd)) throw new DirectError("选区无效。", 400);
    const clean = canonicalText(range.quote);
    if (clean.length !== range.end - range.start || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(clean)) throw new DirectError("选区无效。", 400);
    selectedLength += clean.length;
    if (selectedLength > 1500) throw new DirectError("选区无效。", 400);
    previousEnd = range.end;
  }
  return ranges;
}

export function explainParagraphContext(source: ReaderParagraph[], start: number, mode: string) {
  const paragraphs = source.filter(paragraph => paragraph.end > paragraph.start);
  const index = paragraphs.findIndex(paragraph => paragraph.start <= start && start < paragraph.end);
  if (index < 0) return "";
  const chosen = mode === "paragraph" ? paragraphs.slice(Math.max(0, index - 1), index + 2) : mode === "around" ? [paragraphs[index - 1], paragraphs[index + 1]].filter((paragraph): paragraph is ReaderParagraph => paragraph !== undefined) : [];
  return chosen
    .map(paragraph => paragraph.quote.trim())
    .filter(Boolean)
    .join("\n\n");
}

export async function runDirectAi(config: unknown, article: ReaderArticle, data: Record<string, string>, signal?: AbortSignal, onText?: (text: string) => void) {
  checkAbort(signal);
  const direct = config as Partial<ReaderDirectConfig> | null | undefined;
  if (direct?.kind !== "openai" || typeof direct.apiKey !== "string" || !direct.apiKey.trim()) throw new DirectError("OpenAI 直连配置不可用，请联系管理员。", 503);
  if (!isReaderAiAction(data.action)) throw new DirectError("操作无效。", 400);
  const paragraphs = data.field === article.field ? article.body : data.field === "original" ? article.original : data.field === "terms" ? article.terms : [];
  const params = new URLSearchParams(data);
  const ranges = selectionRanges(params);
  const text = canonicalText(paragraphs.map(paragraph => paragraph.quote).join(""));
  if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw new DirectError("正文已更新，请刷新后重试。", 409);
  const selectedQuote = ranges.map(range => range.quote).join("\n");
  const detail = data.action === "study" ? studyDetailTarget(selectedQuote, params) : undefined;
  const context = detail ? "" : explainParagraphContext(paragraphs, ranges[0]!.start, data.context || "");
  return directAi({ kind: direct.kind, apiKey: direct.apiKey.trim() }, readerAiRequest(data.action, article.item.title, context, selectedQuote, detail), signal, detail ? undefined : onText);
}
