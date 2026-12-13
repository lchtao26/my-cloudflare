import type { ReaderArticle, ReaderParagraph } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { explanationMarkdown } from "./explanation-markdown.ts";

export type ReaderDirectConfig = { kind: "ai302"; apiKey: string; proxyAvailable: boolean; origin: "https://api.302ai.cn" | "https://api.302.ai" };
type Range = { start: number; end: number; quote: string };
export type ResponsesResult = { status?: string; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };

export function explainBody(title: string, context: string, quote: string) {
  return { model: "gpt-6-luna", store: false, reasoning: { effort: "low" }, max_output_tokens: 1500, input: `文章标题：${title}${context ? `\n上下文：\n${context}` : ""}\n\n解释一下：${quote}` };
}

export function outputText(result: ResponsesResult | null): string {
  if (!Array.isArray(result?.output)) return "";
  return result.output
    .flatMap(item => (item?.type === "message" && Array.isArray(item.content) ? item.content : []))
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text)
    .join("\n")
    .trim();
}

export class DirectError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
}

async function directJson(config: ReaderDirectConfig, body: ReturnType<typeof explainBody>, signal?: AbortSignal): Promise<ResponsesResult> {
  if (config.kind !== "ai302" || (config.origin !== "https://api.302ai.cn" && config.origin !== "https://api.302.ai") || !config.apiKey) throw new DirectError("AI 直连配置无效。", 503);
  checkAbort(signal);
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 60000);
  try {
    const response = await fetch(config.origin + "/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    checkAbort(signal);
    if (!response.ok) throw new DirectError(response.status === 401 ? "AI 直连凭证无效，请联系管理员。" : "AI 服务暂不可用，请稍后再试。", response.status);
    const result = (await response.json()) as ResponsesResult;
    checkAbort(signal);
    return result;
  } catch (error) {
    checkAbort(signal);
    if (timedOut) throw new DirectError("AI 请求超时，请重试。", 504);
    if (error instanceof DirectError) throw error;
    if (error instanceof SyntaxError) throw new DirectError("AI 服务返回的数据无效，请稍后重试。", 502);
    throw new DirectError("无法直连 AI，请检查网络或浏览器的跨域访问限制后重试。");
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

export async function runDirectAi(config: ReaderDirectConfig, article: ReaderArticle, data: Record<string, string>, signal?: AbortSignal) {
  if (data.action !== "explain") throw new DirectError("操作无效。", 400);
  const paragraphs = data.field === article.field ? article.body : data.field === "original" ? article.original : data.field === "terms" ? article.terms : [];
  const ranges = selectionRanges(new URLSearchParams(data));
  const text = canonicalText(paragraphs.map(paragraph => paragraph.quote).join(""));
  if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw new DirectError("正文已更新，请刷新后重试。", 409);
  const start = ranges[0]!.start;
  const selectedQuote = ranges.map(range => range.quote).join("\n");
  const context = explainParagraphContext(paragraphs, start, data.context || "");
  const result = await directJson(config, explainBody(article.item.title, context, selectedQuote), signal);
  const explanation = outputText(result);
  if (!explanation || result.status === "incomplete") throw new DirectError("未能生成完整解释，请稍后再试。", 502);
  return { explanation, markdown: explanationMarkdown(explanation) };
}
