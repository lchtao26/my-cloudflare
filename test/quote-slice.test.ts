import assert from "node:assert/strict";
import test from "node:test";
import type { ReaderParagraph } from "../src/reader/data.ts";
import { quoteBetween } from "../src/reader/quote-slice.ts";

const paragraph: ReaderParagraph = {
  parts: [{ text: "openai 完成了第一轮融资" }],
  quote: "openai 完成了第一轮融资",
  start: 0,
  end: 14,
};
const next: ReaderParagraph = {
  parts: [{ text: "下一段" }],
  quote: "下一段",
  start: 14,
  end: 17,
};

test("a token highlight explanation uses only its own quote", () => {
  assert.equal(quoteBetween([paragraph, next], 0, 6), "openai");
});

test("a contiguous token run previews the slice, including the space inside it", () => {
  assert.equal(quoteBetween([paragraph], 0, 8), "openai 完成");
});

test("a whole-paragraph highlight still previews that paragraph", () => {
  assert.equal(quoteBetween([paragraph, next], 0, 14), paragraph.quote);
});

test("an explanation can span paragraph boundaries without adjacent text", () => {
  assert.equal(quoteBetween([paragraph, next], 12, 16), "融资下一");
});
