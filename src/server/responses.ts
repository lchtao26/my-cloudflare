import type { ReaderArticle, ReaderList, ReaderSearchResult } from "../reader/data.ts";

export function readerError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export function readerResponse(data: ReaderList | ReaderArticle | ReaderSearchResult, method: string, cacheable: boolean): Response {
  return new Response(method === "HEAD" ? null : JSON.stringify(data), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheable ? "public, max-age=300, must-revalidate" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
