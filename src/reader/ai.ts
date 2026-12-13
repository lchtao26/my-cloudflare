import type { ReaderArticle, ReaderParagraph } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { explanationMarkdown } from "./explanation-markdown.ts";
import { formatMatchedOriginalUnits, resolveOriginalUnits } from "./paragraph-lines.ts";

export type ReaderDirectConfig = { kind: "ai302"; apiKey: string; proxyAvailable: boolean; origin: "https://api.302ai.cn" | "https://api.302.ai" };
type Range = { start: number; end: number; quote: string };
export type ResponsesResult = { status?: string; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };

export function explainBody(title: string, context: string, quote: string) {
  return { model: "gpt-6-luna", store: false, reasoning: { effort: "low" }, max_output_tokens: 1500, input: `文章标题：${title}${context ? `\n上下文：\n${context}` : ""}\n\n解释一下：${quote}` };
}

function originalChoiceBody(state: Record<string, string>, criteria: Record<string, string>) {
  return { model: "jev-latest", state: JSON.stringify(state), questions: { match: { type: "choice", instructions: "从原文候选段落中，选择与所选译文段落内容最对应的原文。依据语义、实体、细节和段落主旨匹配，不要只按关键词匹配。若都不匹配，也选择最可能的一段。", criteria } } };
}

export function originalRefineBody(quote: string, units: ReadonlyArray<{ quote: string }>) {
  return {
    model: "gpt-6-luna",
    store: false,
    reasoning: { effort: "low" },
    max_output_tokens: 256,
    input: `选中的译文：\n${quote}\n\n原文候选片段（按 0 开始编号）：\n${units.map((unit, index) => `${index}: ${unit.quote}`).join("\n")}\n\n只返回 JSON {"indices":[...]}，indices 是与选中译文对应的原文片段从 0 开始的下标。译文跨多个片段时可以返回多个下标。`,
  };
}

export function originalFragmentIndices(text: string, count: number): number[] | null {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const source = fenced ? fenced[1]! : trimmed;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { indices?: unknown }).indices)) return null;
  const indices = (parsed as { indices: unknown[] }).indices.filter((value): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value < count);
  return indices.length ? indices : null;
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

export type JevResult = { answers?: { match?: { type?: string; choice?: string; confidence?: number } } };

export function originalMatch<T>(result: JevResult | null, candidates: T[]) {
  const answer = result?.answers?.match;
  if (answer?.type !== "choice" || typeof answer.choice !== "string" || !/^p(?:0|[1-9]\d{0,2})$/.test(answer.choice) || typeof answer.confidence !== "number" || !Number.isFinite(answer.confidence)) return null;
  const matched = candidates[Number(answer.choice.slice(1))];
  return matched === undefined ? null : { matched, confidence: answer.confidence };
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

async function directJson<T>(config: ReaderDirectConfig, path: "/v1/responses" | "/typesafeai/v1/systemone", body: object, timeout: number, signal?: AbortSignal): Promise<T> {
  if (config.kind !== "ai302" || (config.origin !== "https://api.302ai.cn" && config.origin !== "https://api.302.ai") || !config.apiKey) throw new DirectError("AI 直连配置无效。", 503);
  checkAbort(signal);
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  try {
    const response = await fetch(config.origin + path, { method: "POST", headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal, credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" });
    checkAbort(signal);
    if (!response.ok) throw new DirectError(response.status === 401 ? "AI 直连凭证无效，请联系管理员。" : "AI 服务暂不可用，请稍后再试。", response.status);
    const result = (await response.json()) as T;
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

export function originalPlan<T extends string | ReaderParagraph>(allCandidates: T[], title: string, start: number, textLength: number, selectedQuote: string, containingQuote?: string) {
  const radius = 3;
  const estimated = Math.min(allCandidates.length - 1, Math.floor((start / Math.max(textLength, 1)) * allCandidates.length));
  const candidates = allCandidates.slice(Math.max(0, estimated - radius), estimated + radius + 1);
  const criteria: Record<string, string> = {};
  candidates.forEach((paragraph, index) => {
    criteria[`p${index}`] = Array.from((typeof paragraph === "string" ? paragraph : paragraph.quote).trim())
      .slice(0, 1200)
      .join("");
  });
  const state: Record<string, string> = { title, selected_paragraph: selectedQuote, estimated_source_position: `${estimated + 1} / ${allCandidates.length}` };
  if (containingQuote !== undefined) {
    state.selected_paragraph = containingQuote.trim() || selectedQuote;
    state.selected_excerpt = selectedQuote;
  }
  return { candidates, body: originalChoiceBody(state, criteria) };
}

export async function runDirectAi(config: ReaderDirectConfig, article: ReaderArticle, data: Record<string, string>, signal?: AbortSignal) {
  const paragraphs = data.field === article.field ? article.body : data.field === "original" ? article.original : data.field === "terms" ? article.terms : [];
  const ranges = selectionRanges(new URLSearchParams(data));
  const text = canonicalText(paragraphs.map(paragraph => paragraph.quote).join(""));
  if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw new DirectError("正文已更新，请刷新后重试。", 409);
  const start = ranges[0]!.start;
  const selectedQuote = ranges.map(range => range.quote).join("\n");
  if (data.action === "explain") {
    const context = explainParagraphContext(paragraphs, start, data.context || "");
    const result = await directJson<ResponsesResult>(config, "/v1/responses", explainBody(article.item.title, context, selectedQuote), 60000, signal);
    const explanation = outputText(result);
    if (!explanation || result.status === "incomplete") throw new DirectError("未能生成完整解释，请稍后再试。", 502);
    return { explanation, markdown: explanationMarkdown(explanation) };
  }
  if (data.action !== "original") throw new DirectError("操作无效。", 400);
  const allCandidates = article.original
    .filter(paragraph => paragraph.end > paragraph.start)
    .map(paragraph => {
      if (!paragraph.parts.some(part => "image" in part)) return paragraph;
      const quote = paragraph.parts
        .map(part => ("text" in part ? part.text : " "))
        .join("")
        .trim();
      return { ...paragraph, quote };
    });
  if (!allCandidates.length) throw new DirectError("这篇文章没有可匹配的原文。", 400);
  const scope = data.scope === "lines" || data.scope === "sentences" ? data.scope : "paragraph";
  const containingQuote = scope === "paragraph" ? undefined : paragraphs.find(p => p.start <= start && start < p.end)?.quote || selectedQuote;
  const { candidates, body } = originalPlan(allCandidates, article.originalTitle || article.item.title, start, text.length, selectedQuote, containingQuote);
  const result = await directJson<JevResult>(config, "/typesafeai/v1/systemone", body, 30000, signal);
  const match = originalMatch(result, candidates);
  if (!match) throw new DirectError("未能匹配原文段落，请稍后再试。", 502);
  const { matched, confidence } = match;
  const fallback = { paragraph: matched.quote.trim(), confidence };
  if (scope === "paragraph") return fallback;
  const units = resolveOriginalUnits(matched, scope);
  if (units.length <= 1) return fallback;
  try {
    const refined = await directJson<ResponsesResult>(config, "/v1/responses", originalRefineBody(selectedQuote, units), 30000, signal);
    const indices = refined.status === "incomplete" ? null : originalFragmentIndices(outputText(refined), units.length);
    const paragraph = indices ? formatMatchedOriginalUnits(matched, units, indices) : "";
    return paragraph ? { ...fallback, paragraph } : fallback;
  } catch {
    checkAbort(signal);
    return fallback;
  }
}
