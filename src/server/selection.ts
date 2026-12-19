import type { ReaderField } from "../reader/data.ts";
import { canonicalText } from "../reader/highlight-anchor.ts";
import { notionSource, type WorkerBindings } from "./bindings.ts";
import type { Excerpt } from "./content.ts";
import { fetchExcerptByShortId } from "./notion.ts";
import { fieldParagraphs } from "./paragraphs.ts";
import { readerError } from "./responses.ts";

type Range = { start: number; end: number; quote: string };

function selectionRanges(data: URLSearchParams): Range[] {
  const rangesJson = data.get("ranges");
  let ranges: Range[];
  if (rangesJson !== null) {
    try {
      ranges = JSON.parse(rangesJson);
    } catch {
      throw readerError("选区无效。", 400);
    }
    if (!Array.isArray(ranges) || !ranges.length || ranges.length > 1500) throw readerError("选区无效。", 400);
  } else {
    const start = data.get("start") || "";
    const end = data.get("end") || "";
    if (!/^(0|[1-9]\d{0,8})$/.test(start) || !/^(0|[1-9]\d{0,8})$/.test(end)) throw readerError("选区无效。", 400);
    ranges = [{ start: Number(start), end: Number(end), quote: data.get("quote") || "" }];
  }
  let previousEnd = 0,
    selectedLength = 0;
  for (const [index, range] of ranges.entries()) {
    if (!range || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || typeof range.quote !== "string" || range.end <= range.start || range.end > 999999999 || (index === 0 ? range.start < previousEnd : range.start <= previousEnd)) throw readerError("选区无效。", 400);
    const clean = canonicalText(range.quote);
    if (clean.length !== range.end - range.start || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(clean)) throw readerError("选区无效。", 400);
    selectedLength += clean.length;
    if (selectedLength > 1500) throw readerError("选区无效。", 400);
    previousEnd = range.end;
  }
  return ranges;
}

export type SubmittedSelection = {
  id: number;
  field: ReaderField;
  ranges: Range[];
  quote: string;
};

export type ArticleSelection = SubmittedSelection & { excerpt: Excerpt; text: string; paragraphs: ReturnType<typeof fieldParagraphs> };

export function parseSelection(id: number, data: URLSearchParams): SubmittedSelection {
  const field = data.get("field");
  if (field !== "original" && field !== "translation" && field !== "terms") throw readerError("选区无效。", 400);
  const ranges = selectionRanges(data);
  return { id, field, ranges, quote: ranges.map(range => range.quote).join("\n") };
}

export async function loadSelection(env: WorkerBindings, submitted: SubmittedSelection): Promise<ArticleSelection> {
  const { id, field, ranges } = submitted;
  const source = notionSource(env, "excerpts");
  if (!source) throw readerError("文章服务未配置。", 503);
  const excerpt = await fetchExcerptByShortId(source, id);
  if (!excerpt) throw readerError("未找到文章。", 404);
  const paragraphs = fieldParagraphs(excerpt, field);
  const text = canonicalText(paragraphs.map(p => p.quote).join(""));
  if (!text) throw readerError("划线内容不存在。", 400);
  if (ranges.some(range => text.slice(range.start, range.end) !== canonicalText(range.quote))) throw readerError("正文已更新，请刷新后重试。", 409);
  return { ...submitted, excerpt, text, paragraphs };
}
