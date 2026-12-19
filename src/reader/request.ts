export class ReaderError extends Error {
  readonly status: number;
  readonly requiresPin: boolean;

  constructor(message: string, status: number, requiresPin = false) {
    super(message);
    this.status = status;
    this.requiresPin = requiresPin;
  }
}

export function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

export async function requestJson<T>(path: string, init?: RequestInit, fallback = "暂时无法读取，请稍后重试。", read?: (response: Response) => Promise<T>): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new ReaderError(fallback, 0);
  }
  if (!response.ok) {
    const data = await response.json<{ error?: string; requiresPin?: boolean }>().catch(() => null);
    throw new ReaderError(data?.error || fallback, response.status, data?.requiresPin);
  }
  try {
    return await (read ? read(response) : response.json());
  } catch (error) {
    if (error instanceof ReaderError || isAbort(error)) throw error;
    throw new ReaderError(fallback, response.status);
  }
}
