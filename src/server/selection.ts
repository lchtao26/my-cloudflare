import { selectionRanges } from "../reader/ai.ts";
import type { ReaderField } from "../reader/data.ts";
import { canonicalText } from "../reader/highlight-anchor.ts";
import { notionSource, type WorkerBindings } from "./bindings.ts";
import type { Excerpt } from "./content.ts";
import { fetchExcerptByShortId } from "./notion.ts";
import { bodyText } from "./paragraphs.ts";
import { readerError } from "./responses.ts";

export type SubmittedSelection = {
  id: number;
  field: ReaderField;
  ranges: ReturnType<typeof selectionRanges>;
  quote: string;
};

export type ArticleSelection = SubmittedSelection & { excerpt: Excerpt; text: string };

export function parseSelection(id: number, data: URLSearchParams): SubmittedSelection {
  const field = data.get("field");
  if (field !== "original" && field !== "translation" && field !== "terms") throw readerError("选区无效。", 400);
  try {
    const ranges = selectionRanges(data);
    return { id, field, ranges, quote: ranges.map(range => range.quote).join("\n") };
  } catch {
    throw readerError("选区无效。", 400);
  }
}

export async function loadSelection(env: WorkerBindings, submitted: SubmittedSelection): Promise<ArticleSelection> {
  const { id, field, ranges } = submitted;
  const source = notionSource(env, "excerpts");
  if (!source) throw readerError("文章服务未配置。", 503);
  const excerpt = await fetchExcerptByShortId(source, id);
  if (!excerpt) throw readerError("未找到文章。", 404);
  const text = bodyText(excerpt, field);
  if (text === null) throw readerError("划线内容不存在。", 400);
  if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw readerError("正文已更新，请刷新后重试。", 409);
  return { ...submitted, excerpt, text };
}
