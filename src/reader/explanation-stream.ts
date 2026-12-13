export const EXPLANATION_STREAM_TYPE = "application/x-ndjson";

export type ReaderAiAction = "explain" | "study";

export function isReaderAiAction(action: string): action is ReaderAiAction {
  return action === "explain" || action === "study";
}

export type ExplanationFrame<T> = { type: "delta"; delta: string } | { type: "result"; result: T } | { type: "error"; error: string; status: number };

export class InvalidExplanationStream extends Error {}

export function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
}

export async function readStreamLines<T>(response: Response, signal: AbortSignal | undefined, onLine: (line: string) => T | undefined): Promise<T> {
  checkAbort(signal);
  if (!response.body) throw new InvalidExplanationStream();
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel);
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      checkAbort(signal);
      try {
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      } catch {
        throw new InvalidExplanationStream();
      }
      let offset = 0;
      while (offset < buffer.length) {
        const index = buffer.slice(offset).search(/[\r\n]/);
        const end = index < 0 ? buffer.length : offset + index;
        if (!done && (index < 0 || (end === buffer.length - 1 && buffer[end] === "\r"))) break;
        const result = onLine(buffer.slice(offset, end));
        checkAbort(signal);
        if (result !== undefined) return result;
        offset = end + (buffer[end] === "\r" && buffer[end + 1] === "\n" ? 2 : 1);
      }
      if (done) throw new InvalidExplanationStream();
      buffer = buffer.slice(offset);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}
