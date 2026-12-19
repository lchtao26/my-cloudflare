import { logger } from "@sentry/core";
import { explanationMarkdown } from "../reader/explanation-markdown.ts";
import { checkAbort, InvalidExplanationStream, readStreamLines } from "../reader/explanation-stream.ts";
import type { WorkerBindings } from "./bindings.ts";
import { readerError } from "./responses.ts";

type ProviderFailure = { code?: unknown; type?: unknown; err_code?: unknown };
type ResponsesResult = ProviderFailure & { status?: string; error?: ProviderFailure; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };

type Route = { name: string; endpoint: string; apiKey: string };

export function aiRoutes(env: Pick<WorkerBindings, "OPENAI_API_KEY" | "AI302_API_KEY">, colo?: unknown): Route[] {
  const openai = { name: "OpenAI", endpoint: "https://api.openai.com/v1/responses", apiKey: env.OPENAI_API_KEY?.trim() || "" };
  const ai302 = { name: "302.AI", endpoint: "https://api.302ai.cn/v1/responses", apiKey: env.AI302_API_KEY?.trim() || "" };
  if (openai.apiKey === ai302.apiKey) return [];
  return (colo === "HKG" ? [ai302, openai] : [openai, ai302]).filter(route => route.apiKey);
}

class ProviderError extends Error {
  readonly retryable: boolean;
  readonly status: number;
  constructor(message: string, retryable = false, status = 502) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
}

function providerError(failure?: ProviderFailure, status?: number, label = "AI") {
  const codes = [failure?.code, failure?.type, failure?.err_code];
  const matches = (pattern: RegExp) => codes.some(code => typeof code === "string" && pattern.test(code));
  const unavailable = `${label}服务暂不可用，请稍后再试。`;
  if (matches(/policy|content_filter|safety|moderation|refusal/i)) return new ProviderError(unavailable);
  if (codes.includes("unsupported_country_region_territory")) return new ProviderError("AI 服务不支持当前地区。", status === undefined || status === 403);
  if (status === 402 || matches(/^(insufficient_(quota|balance)|billing_error|credit_balance_exhausted|(organization|project|api_key)_spend_limit_exceeded|organization_usage_limit_exceeded)$/)) return new ProviderError("AI 服务额度不足，请联系管理员。");
  if (status === 401 || codes.includes("invalid_api_key") || codes.includes("authentication_error")) return new ProviderError("AI 服务的凭证无效，请联系管理员。");
  if (codes.includes(-10014) || codes.includes("-10014")) return new ProviderError(unavailable, true);
  if (status === 403) return new ProviderError("AI 服务拒绝访问，请联系管理员。");
  if (matches(/^(invalid_request_error|invalid_prompt|context_length_exceeded)$/)) return new ProviderError(unavailable);
  if (status === 429 || (!status && matches(/^(rate_limit_error|rate_limit_exceeded|slow_down)$/))) return new ProviderError("AI 请求过于频繁，请稍后重试。", true);
  if (status === 408 || status === 504 || (!status && matches(/^(timeout|request_timeout)$/))) return new ProviderError("AI 请求超时，请重试。", true, 504);
  if (!status && !matches(/^(server_error|service_unavailable|overloaded_error)$/)) return new InvalidExplanationStream();
  return new ProviderError(unavailable, !status || status >= 500);
}

async function readJson(response: Response, signal: AbortSignal): Promise<ResponsesResult> {
  if (!response.body) return response.json();
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal });
  return new Response(stream).json();
}

export function readerAiRequest(title: string, context: string, quote: string) {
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

async function readAiText(response: Response, signal: AbortSignal, onDelta?: (delta: string) => void) {
  let result: ResponsesResult | null;
  if (onDelta && response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")) {
    let data: string[] = [];
    result = await readStreamLines(response, signal, line => {
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      if (line !== "" || data.length === 0) return;
      const payload = data.join("\n");
      data = [];
      if (payload === "[DONE]") throw new InvalidExplanationStream();
      const event = JSON.parse(payload) as (ProviderFailure & { type?: string; delta?: string; response?: ResponsesResult; error?: ProviderFailure }) | null;
      if (typeof event?.type !== "string") throw new InvalidExplanationStream();
      switch (event.type) {
        case "response.output_text.delta":
          if (typeof event.delta !== "string") throw new InvalidExplanationStream();
          if (event.delta) onDelta(event.delta);
          break;
        case "response.completed":
          return event.response ?? null;
        case "response.failed":
        case "error":
          throw providerError(event.response?.error ?? event.error ?? event);
        case "response.refusal.delta":
        case "response.incomplete":
          throw new InvalidExplanationStream();
      }
    });
  } else {
    result = await readJson(response, signal);
  }
  checkAbort(signal);
  if (result?.error || result?.err_code || result?.status === "failed") throw providerError(result.error ?? result);
  const explanation = outputText(result);
  if (!explanation || (result?.status !== undefined && result.status !== "completed")) throw new InvalidExplanationStream();
  return explanation;
}

type ReaderAiRequest = ReturnType<typeof readerAiRequest>;

async function callProvider(route: Route, request: ReaderAiRequest, signal: AbortSignal, onDelta?: (delta: string) => void) {
  const response = await fetch(route.endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${route.apiKey}`, "Content-Type": "application/json", "User-Agent": "Reader/1.0", Accept: onDelta ? "text/event-stream" : "application/json" },
    body: JSON.stringify(onDelta ? { ...request, stream: true } : request),
    signal,
    redirect: "manual",
  });
  checkAbort(signal);
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    void response.body?.cancel().catch(() => {});
    throw new ProviderError("解释服务暂不可用，请稍后再试。");
  }
  if (!response.ok) {
    const body = await readJson(response, signal).catch(error => {
      // An unreadable 4xx is not evidence of a region block.
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) return null;
      checkAbort(signal);
      if (error instanceof Error && error.name === "TimeoutError") throw error;
      return null;
    });
    const failure = providerError(body?.error ?? body ?? undefined, response.status, "解释");
    const metadata = { status: response.status, reason: failure.message };
    logger.error("Explanation API request failed", metadata);
    console.error("Explanation API request failed", metadata);
    throw failure;
  }
  const explanation = await readAiText(response, signal, onDelta);
  return { explanation, markdown: explanationMarkdown(explanation) };
}

export async function proxyAi(routes: Route[], request: ReaderAiRequest, signal: AbortSignal, onDelta?: (delta: string) => void) {
  const timeout = AbortSignal.timeout(60_000);
  for (const [index, route] of routes.entries()) {
    checkAbort(signal);
    if (timeout.aborted) throw readerError("解释超时，请重试。", 504);
    const firstContent = new AbortController();
    const upstream = AbortSignal.any([signal, timeout, firstContent.signal]);
    const hasAlternate = index + 1 < routes.length;
    const timer = hasAlternate ? setTimeout(() => firstContent.abort(), 15_000) : undefined;
    let sent = false;
    try {
      const result = await callProvider(
        route,
        request,
        upstream,
        onDelta &&
          (delta => {
            sent = true;
            clearTimeout(timer);
            onDelta(delta);
          }),
      );
      checkAbort(upstream);
      return result;
    } catch (error) {
      checkAbort(signal);
      if (timeout.aborted) throw readerError("解释超时，请重试。", 504);
      let failure: ProviderError;
      if (error instanceof ProviderError) failure = error;
      else if (firstContent.signal.aborted || (error instanceof Error && error.name === "TimeoutError")) failure = new ProviderError("解释超时，请重试。", true, 504);
      else if (error instanceof InvalidExplanationStream || error instanceof SyntaxError) failure = new ProviderError("未能生成完整解释，请稍后再试。");
      else failure = new ProviderError(`无法连接 ${route.name}，请稍后重试。`, error instanceof TypeError);
      if (sent || !hasAlternate || !failure.retryable) throw readerError(failure.message, failure.status);
    } finally {
      clearTimeout(timer);
    }
  }
  throw readerError("解释暂不可用。", 503);
}
