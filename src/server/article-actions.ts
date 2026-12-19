import { signedArticleRequest } from "./article-request.ts";
import { runReaderAi } from "./ai.ts";
import { notionSource, type WorkerBindings } from "./bindings.ts";
import { NOTION_PAGE_ID, readerItem } from "./content.ts";
import { deleteHighlight, highlightId, relocateHighlight, saveHighlights } from "./highlights.ts";
import { addInstapaper } from "./instapaper.ts";
import { fetchExcerptByShortId, fetchNotionJson, notionHeaders } from "./notion.ts";
import { OPEN_API_FAVORITES_TAG, purgeOpenApiCache, type OpenApiCacheContext } from "./open-api.ts";
import { readerError } from "./responses.ts";
import { parseSelection, loadSelection } from "./selection.ts";
import { shareCodeId, shareUrl } from "./share-code.ts";
import { deleteWord, saveWord } from "./wordbook.ts";

export function articleAction(request: Request, env: WorkerBindings, operation: "favorite" | "add-later", code: string, ctx?: OpenApiCacheContext) {
  const shortId = shareCodeId(code);
  if (shortId === null) return new Response("Not found", { status: 404 });
  const source = notionSource(env, "excerpts");
  return signedArticleRequest(
    request,
    env,
    code,
    async ({ favorite: desired }) => {
      if (!source) throw new Error("Notion is not configured");
      const excerpt = await fetchExcerptByShortId(source, shortId);
      if (!excerpt) return false;
      if (operation === "add-later") {
        await addInstapaper(env, excerpt.originalUrl || shareUrl(new URL(request.url).origin, code), excerpt.originalTitle || excerpt.title);
        return { added: true };
      }
      if (!NOTION_PAGE_ID.test(excerpt.id)) return false;
      const response = await fetchNotionJson(`https://api.notion.com/v1/pages/${encodeURIComponent(excerpt.id)}`, {
        method: "PATCH",
        headers: { ...notionHeaders(source), "Content-Type": "application/json" },
        body: JSON.stringify({ properties: { 已收藏: { checkbox: desired } } }),
      });
      if (!response.ok) throw new Error(`Notion returned ${response.status}`);
      purgeOpenApiCache(ctx, [OPEN_API_FAVORITES_TAG]);
      return true;
    },
    operation === "add-later"
      ? { errorMessage: "加入待读失败，请稍后再试。" }
      : {
          async favoriteArticle() {
            const excerpt = source && (await fetchExcerptByShortId(source, shortId));
            return excerpt ? readerItem(excerpt) : null;
          },
        },
  );
}

export function selectionRequest(request: Request, env: WorkerBindings, code: string, ctx?: OpenApiCacheContext) {
  const id = shareCodeId(code);
  if (id === null) return readerError("未找到文章。", 404);
  if (!env.HIGHLIGHTS_DB) return readerError("划线数据库未配置。", 503);
  const db = env.HIGHLIGHTS_DB;
  return signedArticleRequest(
    request,
    env,
    code,
    async ({ favorite: desired, data }) => {
      const action = data.get("action") || "";
      if (action === "verify") return { verified: true };
      if (action === "delete-word") return deleteWord(db, id, data.get("id") || "", ctx);
      if (action === "delete") return deleteHighlight(db, id, highlightId(data), ctx);
      const usesAi = action === "explain";
      if (action && action !== "highlight" && action !== "relocate" && action !== "save-word" && !usesAi) throw readerError("操作无效。", 400);
      if (action === "save-word" && (data.has("head") || data.has("word"))) throw readerError("生词本已更新，请刷新页面后重试。", 409);
      const relocateId = action === "relocate" ? highlightId(data) : null;
      const submitted = parseSelection(id, data);
      if (relocateId && submitted.ranges.length !== 1) throw readerError("重新定位仅支持单个连续选区。", 400);
      if (usesAi) return runReaderAi(request, env, { data, desired, submitted, db, ctx });
      const selection = await loadSelection(env, submitted);
      if (action === "save-word") return saveWord(db, selection, ctx);
      if (relocateId) return relocateHighlight(db, selection, relocateId, ctx);
      const highlights = await saveHighlights(db, selection, ctx);
      return data.get("ranges") === null ? { highlight: highlights[0], highlights } : { highlights };
    },
    { maxBytes: 65536, errorMessage: "请求失败，请稍后再试。" },
  );
}
