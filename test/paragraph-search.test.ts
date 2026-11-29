import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReaderArticle, ReaderParagraph } from "../src/reader/data.ts";
import { searchParagraphs } from "../src/reader/paragraph-search.ts";

function paragraph(quote: string): ReaderParagraph {
  return { parts: [{ text: quote }], quote, start: 0, end: quote.length };
}

test("paragraph search matches displayed text in every section and keeps its position", () => {
  const article = {
    field: "original",
    body: [paragraph("第一段文字"), paragraph("Hello 世界")],
    original: [paragraph("Other HELLO paragraph")],
    terms: [paragraph("世界的解释")],
  } as ReaderArticle;
  assert.deepEqual(searchParagraphs(article, " hello "), [
    { section: "body", field: "original", index: 1, text: "Hello 世界" },
    { section: "original", field: "original", index: 0, text: "Other HELLO paragraph" },
  ]);
  assert.deepEqual(searchParagraphs(article, "世界"), [
    { section: "body", field: "original", index: 1, text: "Hello 世界" },
    { section: "terms", field: "terms", index: 0, text: "世界的解释" },
  ]);
  assert.deepEqual(searchParagraphs(article, "  "), []);
  assert.deepEqual(searchParagraphs(article, "不存在"), []);
});
