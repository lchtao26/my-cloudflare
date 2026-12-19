import { resolveLineSentences } from "../reader/paragraph-lines.ts";
import { quoteBetween } from "../reader/quote-slice.ts";
import { wordKey } from "../reader/wordbook.ts";
import type { ArticleSelection } from "./selection.ts";
import { readerError } from "./responses.ts";

const sentenceSideLimit = 240;

// Selection offsets omit whitespace. Public offsets count UTF-16 units in the saved sentence.
function rawIndex(text: string, index: number) {
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i]!)) continue;
    if (index === 0) return i;
    index--;
  }
  throw readerError("选区无效。", 400);
}

function language(word: string, fallback: string) {
  if (/[ぁ-ヿ]/.test(word)) return "ja";
  if (/[a-z]/i.test(word) && !/[一-龯]/.test(word)) return "en";
  return fallback.split("-")[0].toLowerCase();
}

function neighbor(text: string, current: string) {
  if (text === current || text.length > 200 || !/[\p{L}\p{N}]/u.test(text)) return "";
  return text;
}

// Use only the selected paragraphs, without guessing alignment to the other language.
export function wordContexts({ excerpt, field, paragraphs, ranges }: ArticleSelection) {
  const sentences = paragraphs.flatMap(p => {
    if (!ranges.some(r => r.start < p.end && r.end > p.start)) return [];
    return resolveLineSentences(p).map(s => ({ ...s, paragraph: p.start }));
  });
  return ranges.map(range => {
    const first = sentences.findIndex(s => s.end > range.start);
    const last = sentences.findIndex(s => s.end >= range.end);
    if (first < 0 || last < first) throw readerError("选区无效。", 400);
    const left = sentences[first];
    const right = sentences[last];
    const from = rawIndex(left.quote, range.start - left.start);
    const to = rawIndex(right.quote, range.end - right.start - 1) + 1;
    const word = paragraphs
      .filter(p => p.end > range.start && p.start < range.end)
      .map(p => quoteBetween([p], range.start, range.end))
      .join("\n\n");
    if (!word || !/[\p{L}\p{N}]/u.test(word)) throw readerError("请选择包含文字或数字的生词。", 400);
    const lang = language(word, field === "original" ? excerpt.originalLang : excerpt.lang);
    const head = word.replace(/\s+/g, " ").trim();
    const prefix = Array.from(left.quote.slice(0, from));
    const suffix = Array.from(right.quote.slice(to));
    const leading = prefix.length > sentenceSideLimit ? "…" + prefix.slice(-sentenceSideLimit).join("") : prefix.join("");
    const trailing = suffix.length > sentenceSideLimit ? suffix.slice(0, sentenceSideLimit).join("") + "…" : suffix.join("");
    const text = leading + word + trailing;
    const prev = sentences[first - 1];
    const next = sentences[last + 1];
    const before = prefix.length <= sentenceSideLimit && prev?.paragraph === left.paragraph ? neighbor(prev.quote, text) : "";
    const after = suffix.length <= sentenceSideLimit && next?.paragraph === right.paragraph ? neighbor(next.quote, text) : "";
    const details = {
      word,
      offset: leading.length,
      before,
      after,
      title: (field === "original" && excerpt.originalTitle) || excerpt.title,
      author: excerpt.author,
      source: excerpt.sourceTitle,
      chapter: excerpt.chapter,
    };
    return { id: crypto.randomUUID(), key: wordKey(lang, head), lang, head, word, position: range.start, text, details };
  });
}
