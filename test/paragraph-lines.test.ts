import assert from "node:assert/strict";
import test from "node:test";
import type { ReaderParagraph } from "../src/reader/data.ts";
import { explanationMarkdown, type MarkdownNode } from "../src/reader/explanation-markdown.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";
import { chooserLeftAction, chooserSubmit, createChooserState, mergeSelectedLines, refineLineChoice, resolveParagraphLines as paragraphLines, returnToLineChoices, toggleCharChoice, toggleLineChoice } from "../src/reader/paragraph-lines.ts";

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function paragraph(quote: string, start = 0): ReaderParagraph {
  return {
    parts: [{ text: quote }],
    quote,
    start,
    end: start + canonicalText(quote).length,
  };
}

function markdownParagraph(source: string, quote: string, start = 0): ReaderParagraph {
  return { ...paragraph(quote, start), parts: [{ text: quote, markdown: explanationMarkdown(source, true) }] };
}

function assertValidServerRanges(ranges: Array<{ start: number; end: number; quote: string }>) {
  let prevEnd = -1;
  for (const [index, range] of ranges.entries()) {
    assert.ok(range.end > range.start);
    assert.ok(index === 0 ? range.start >= 0 : range.start > prevEnd, `expected strictly non-adjacent ranges: ${JSON.stringify(ranges)}`);
    const clean = canonicalText(range.quote);
    assert.equal(clean.length, range.end - range.start);
    assert.equal(LONE_SURROGATE.test(clean), false);
    prevEnd = range.end;
  }
}

test("a long logical line stays one complete item without a viewport-dependent split", () => {
  const quote = "同一句话在窄屏上会自然折行，但仍然是一个完整条目。".repeat(40);
  const p = paragraph(quote, 40);
  assert.deepEqual(paragraphLines(p), [{ start: 40, end: 40 + quote.length, quote }]);
});

test("long Markdown list items stay complete and exclude bullet glyphs from canonical offsets", () => {
  const first = "这是完整的一句话，屏幕折行不会把列表项拆开。".repeat(30);
  const p = markdownParagraph(`- ${first}\n- 下一项`, `${first}下一项`, 7);
  assert.deepEqual(paragraphLines(p), [
    { start: 7, end: 7 + first.length, quote: first },
    { start: 7 + first.length, end: 10 + first.length, quote: "下一项" },
  ]);
});

test("explicit text newlines split logical lines and preserve source spaces", () => {
  const p = paragraph("  Hello  world\n\nfrom Tokyo\r\nreader  ", 40);
  assert.deepEqual(paragraphLines(p), [
    { start: 40, end: 50, quote: "Hello  world" },
    { start: 50, end: 59, quote: "from Tokyo" },
    { start: 59, end: 65, quote: "reader" },
  ]);
});

test("Markdown headings, paragraphs, and breaks split while inline formatting and links stay together", () => {
  const p = markdownParagraph("## 标题\n\n甲**乙**[丙](https://example.com)*丁*`戊`。\n己  \n庚\n\n辛", "标题甲乙丙丁戊。\n己\n庚辛", 100);
  assert.deepEqual(paragraphLines(p), [
    { start: 100, end: 102, quote: "标题" },
    { start: 102, end: 108, quote: "甲乙丙丁戊。" },
    { start: 108, end: 109, quote: "己" },
    { start: 109, end: 110, quote: "庚" },
    { start: 110, end: 111, quote: "辛" },
  ]);
});

test("tight, loose, and ordered Markdown lists split items even when the quote has no separators", () => {
  for (const source of ["- 第一项\n- 第二项", "- 第一项\n\n- 第二项", "3. 第一项\n4. 第二项"]) {
    const p = markdownParagraph(source, "第一项第二项", 20);
    assert.deepEqual(paragraphLines(p), [
      { start: 20, end: 23, quote: "第一项" },
      { start: 23, end: 26, quote: "第二项" },
    ]);
  }
});

test("duplicate text and Unicode keep distinct UTF-16 offsets and exact source slices", () => {
  const p = paragraph("  😀 x  👨‍👩‍👧\n重复  空格\n😀 x  👨‍👩‍👧  ", 5);
  const lines = paragraphLines(p);
  assert.deepEqual(lines, [
    { start: 5, end: 16, quote: "😀 x  👨‍👩‍👧" },
    { start: 16, end: 20, quote: "重复  空格" },
    { start: 20, end: 31, quote: "😀 x  👨‍👩‍👧" },
  ]);
  const disjoint = mergeSelectedLines(p, lines, new Set([2, 0]));
  assert.deepEqual(disjoint, [
    { start: 5, end: 16, quote: "😀 x  👨‍👩‍👧" },
    { start: 20, end: 31, quote: "😀 x  👨‍👩‍👧" },
  ]);
  assertValidServerRanges(disjoint);
  assert.deepEqual(mergeSelectedLines(p, lines, new Set([2, 0, 1])), [{ start: 5, end: 31, quote: "😀 x  👨‍👩‍👧\n重复  空格\n😀 x  👨‍👩‍👧" }]);
});

test("repeated Markdown list items retain their occurrence offsets when selected", () => {
  const p = markdownParagraph("- 重复内容\n- 重复内容\n- 重复内容", "重复内容重复内容重复内容", 10);
  const lines = paragraphLines(p);
  assert.deepEqual(lines, [
    { start: 10, end: 14, quote: "重复内容" },
    { start: 14, end: 18, quote: "重复内容" },
    { start: 18, end: 22, quote: "重复内容" },
  ]);
  const adjacent = mergeSelectedLines(p, lines, new Set([1, 0]));
  assert.deepEqual(adjacent, [{ start: 10, end: 18, quote: "重复内容重复内容" }]);
  assertValidServerRanges(adjacent);
  const disjoint = mergeSelectedLines(p, lines, new Set([0, 2]));
  assert.deepEqual(disjoint, [
    { start: 10, end: 14, quote: "重复内容" },
    { start: 18, end: 22, quote: "重复内容" },
  ]);
  assertValidServerRanges(disjoint);
});

test("text parts stay together until an image boundary, and Markdown images add no canonical text", () => {
  const p = paragraph("前 半后段", 30);
  p.parts = [{ text: "前 " }, { text: "半" }, { image: "/image" }, { text: "后段" }];
  assert.deepEqual(paragraphLines(p), [
    { start: 30, end: 32, quote: "前 半" },
    { start: 32, end: 34, quote: "后段" },
  ]);
  assert.deepEqual(paragraphLines(markdownParagraph("前![图片](https://example.com/image.png)后", "前后", 10)), [
    { start: 10, end: 11, quote: "前" },
    { start: 11, end: 12, quote: "后" },
  ]);
  assert.deepEqual(paragraphLines({ parts: [{ image: "/image" }], quote: "", start: 6, end: 6 }), []);
  assert.deepEqual(paragraphLines(paragraph(" \n\n ")), []);
});

test("a nested block flushes on both edges so the following inline text stays its own item", () => {
  const nested: MarkdownNode[] = [
    {
      type: "element",
      tag: "li",
      children: [
        { type: "text", text: "甲" },
        {
          type: "element",
          tag: "ul",
          children: [{ type: "element", tag: "li", children: [{ type: "text", text: "乙" }] }],
        },
        { type: "text", text: "丙" },
      ],
    },
  ];
  const nestedQuote = "甲乙丙";
  const nestedParagraph: ReaderParagraph = { ...paragraph(nestedQuote, 4), parts: [{ text: nestedQuote, markdown: nested }] };
  assert.deepEqual(paragraphLines(nestedParagraph), [
    { start: 4, end: 5, quote: "甲" },
    { start: 5, end: 6, quote: "乙" },
    { start: 6, end: 7, quote: "丙" },
  ]);

  const trailing: MarkdownNode[] = [
    { type: "element", tag: "blockquote", children: [{ type: "text", text: "甲" }] },
    { type: "text", text: "乙" },
  ];
  const trailingParagraph: ReaderParagraph = { ...paragraph("甲乙", 8), parts: [{ text: "甲乙", markdown: trailing }] };
  assert.deepEqual(paragraphLines(trailingParagraph), [
    { start: 8, end: 9, quote: "甲" },
    { start: 9, end: 10, quote: "乙" },
  ]);
});

test("multiline chooser selects lines, refines only one line to graphemes, and restores prior line selections on return", () => {
  const p = paragraph("Alpha beta\nGamma delta\nEpsilon", 100);
  const lines = paragraphLines(p);
  assert.equal(lines.length, 3);

  let state = createChooserState(lines);
  assert.equal(state.kind, "lines");
  assert.equal(chooserLeftAction(state), "close");
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "paragraph" });

  state = toggleLineChoice(state, 0, lines.length);
  state = toggleLineChoice(state, 2, lines.length);
  assert.equal(chooserLeftAction(state), "close");
  assert.deepEqual(chooserSubmit(state, p, lines), {
    kind: "ranges",
    ranges: [
      { start: 100, end: 109, quote: "Alpha beta" },
      { start: 119, end: 126, quote: "Epsilon" },
    ],
  });

  state = refineLineChoice(state, lines, 1);
  assert.equal(state.kind, "chars");
  assert.equal(chooserLeftAction(state), "back");
  assert.deepEqual(state.line, lines[1]);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "disabled" });

  state = toggleCharChoice(state, 0, 10);
  state = toggleCharChoice(state, 1, 10);
  state = toggleCharChoice(state, 5, 10);
  const charSubmit = chooserSubmit(state, p, lines);
  assert.deepEqual(charSubmit, {
    kind: "ranges",
    ranges: [
      { start: 109, end: 111, quote: "Ga" },
      { start: 114, end: 115, quote: "d" },
    ],
  });
  assertValidServerRanges(charSubmit.ranges);

  const restored = returnToLineChoices(state);
  assert.equal(restored.kind, "lines");
  assert.equal(chooserLeftAction(restored), "close");
  assert.deepEqual([...restored.selectedLines], [0, 2]);
  assert.deepEqual(chooserSubmit(restored, p, lines), {
    kind: "ranges",
    ranges: [
      { start: 100, end: 109, quote: "Alpha beta" },
      { start: 119, end: 126, quote: "Epsilon" },
    ],
  });
});

test("single-line paragraph opens directly in character selection while keeping whole-paragraph actions and close button", () => {
  const p = paragraph("单行文本", 20);
  const lines = paragraphLines(p);
  assert.equal(lines.length, 1);

  let state = createChooserState(lines);
  assert.equal(state.kind, "chars");
  assert.equal(state.returnLines, null);
  assert.equal(chooserLeftAction(state), "close");
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "paragraph" });
  assert.equal(returnToLineChoices(state), state);

  state = toggleCharChoice(state, 1, 4);
  state = toggleCharChoice(state, 2, 4);
  assert.equal(chooserLeftAction(state), "close");
  const selected = chooserSubmit(state, p, lines);
  assert.deepEqual(selected, {
    kind: "ranges",
    ranges: [{ start: 21, end: 23, quote: "行文" }],
  });
  assertValidServerRanges(selected.ranges);

  const nextParagraph = paragraph("另一段\n第二行", 50);
  const nextLines = paragraphLines(nextParagraph);
  const fresh = createChooserState(nextLines);
  assert.equal(fresh.kind, "lines");
  assert.equal(fresh.selectedLines.size, 0);
});
