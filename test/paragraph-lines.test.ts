import assert from "node:assert/strict";
import test from "node:test";
import type { ReaderParagraph } from "../src/reader/data.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";
import {
  chooserLeftAction,
  chooserSubmit,
  createChooserState,
  fallbackParagraphLines,
  measureLinesFromTextNodes,
  measureParagraphLines,
  mergeSelectedLines,
  refineLineChoice,
  resolveParagraphLines,
  returnToLineChoices,
  toggleCharChoice,
  toggleLineChoice,
  type MeasuredTextNode,
  type TextRect,
} from "../src/reader/paragraph-lines.ts";

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function paragraph(quote: string, start = 0): ReaderParagraph {
  return {
    parts: [{ text: quote }],
    quote,
    start,
    end: start + canonicalText(quote).length,
  };
}

function rectForLine(lineIndex: number, jitter = 0, width = 10, height = 20): TextRect {
  const top = 100 + lineIndex * 32 + jitter;
  return { top, bottom: top + height, width, height };
}

function wrappedNode(text: string, lineOfIndex: (utf16Index: number) => number | null, jitterOfIndex?: (utf16Index: number) => number): MeasuredTextNode {
  return {
    data: text,
    measureRects(start, end) {
      const seen = new Map<number, TextRect>();
      for (let i = start; i < end; i++) {
        if (/\s/.test(text[i]!)) continue;
        const line = lineOfIndex(i);
        if (line === null) continue;
        const jitter = jitterOfIndex ? jitterOfIndex(i) : 0;
        if (!seen.has(line)) seen.set(line, rectForLine(line, jitter));
      }
      return [...seen.values()];
    },
  };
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

test("soft-wrapped text splits into visible lines with canonical offsets and preserves spaces when merged", () => {
  const p = paragraph("Hello world from Tokyo reader", 40);
  const node = wrappedNode(p.quote, index => (index < 11 ? 0 : index < 22 ? 1 : 2));
  const lines = measureLinesFromTextNodes([node], p);
  assert.deepEqual(lines, [
    { start: 40, end: 50, quote: "Hello world" },
    { start: 50, end: 59, quote: "from Tokyo" },
    { start: 59, end: 65, quote: "reader" },
  ]);

  const adjacent = mergeSelectedLines(p, lines, new Set([1, 0]));
  assert.deepEqual(adjacent, [{ start: 40, end: 59, quote: "Hello world from Tokyo" }]);
  assertValidServerRanges(adjacent);

  const disjoint = mergeSelectedLines(p, lines, new Set([0, 2]));
  assert.deepEqual(disjoint, [
    { start: 40, end: 50, quote: "Hello world" },
    { start: 59, end: 65, quote: "reader" },
  ]);
  assertValidServerRanges(disjoint);
});

test("inline markdown, links, marks, and baseline jitter on one visual line stay grouped while soft wraps split across nodes", () => {
  const quote = "这是重点链接内容并且换行到第二行";
  const p = paragraph(quote, 120);
  const nodes: MeasuredTextNode[] = [
    wrappedNode("这是", () => 0),
    wrappedNode(
      "重点",
      () => 0,
      () => 2,
    ),
    wrappedNode(
      "链接",
      () => 0,
      () => -1,
    ),
    wrappedNode("内容并且换行到第二行", index => (index < 4 ? 0 : 1)),
  ];
  const lines = measureLinesFromTextNodes(nodes, p);
  assert.deepEqual(lines, [
    { start: 120, end: 130, quote: "这是重点链接内容并且" },
    { start: 130, end: 136, quote: "换行到第二行" },
  ]);
  assertValidServerRanges(lines.slice(0, 1));
  assertValidServerRanges(lines.slice(1, 2));
});

test("explicit breaks, list items, and duplicate text keep distinct canonical offsets", () => {
  const quote = "重复内容\n重复内容\n重复内容";
  const p = paragraph(quote, 10);
  const nodes: MeasuredTextNode[] = [wrappedNode("重复内容", () => 0), wrappedNode("重复内容", () => 1), wrappedNode("重复内容", () => 2)];
  const lines = measureLinesFromTextNodes(nodes, p);
  assert.deepEqual(lines, [
    { start: 10, end: 14, quote: "重复内容" },
    { start: 14, end: 18, quote: "重复内容" },
    { start: 18, end: 22, quote: "重复内容" },
  ]);

  const firstAndThird = mergeSelectedLines(p, lines, new Set([0, 2]));
  assert.deepEqual(firstAndThird, [
    { start: 10, end: 14, quote: "重复内容" },
    { start: 18, end: 22, quote: "重复内容" },
  ]);
  assertValidServerRanges(firstAndThird);

  const allThree = mergeSelectedLines(p, lines, new Set([2, 0, 1]));
  assert.deepEqual(allThree, [{ start: 10, end: 22, quote }]);
  assertValidServerRanges(allThree);
});

test("wrapped emoji and ZWJ sequences never split surrogate pairs or grapheme clusters", () => {
  const quote = "前缀👨‍👩‍👧😀后缀🇨🇳";
  const p = paragraph(quote, 5);
  const familyEnd = "前缀👨‍👩‍👧".length;
  const node = wrappedNode(quote, index => (index < familyEnd ? 0 : 1));
  const lines = measureLinesFromTextNodes([node], p);
  assert.deepEqual(lines, [
    { start: 5, end: 5 + familyEnd, quote: "前缀👨‍👩‍👧" },
    { start: 5 + familyEnd, end: p.end, quote: "😀后缀🇨🇳" },
  ]);
  for (const line of lines) assertValidServerRanges([line]);
});

test("unmeasurable characters attach without gaps and unmeasurable or mismatched DOM falls back safely", () => {
  const quoteWithInvisible = "甲\u200b乙丙";
  const pInvisible = paragraph(quoteWithInvisible, 0);
  const invisibleNode = wrappedNode(quoteWithInvisible, index => (index === 1 ? null : index === 0 ? 0 : 1));
  const measuredInvisible = measureLinesFromTextNodes([invisibleNode], pInvisible);
  assert.deepEqual(measuredInvisible, [
    { start: 0, end: 2, quote: "甲\u200b" },
    { start: 2, end: 4, quote: "乙丙" },
  ]);
  assertValidServerRanges(mergeSelectedLines(pInvisible, measuredInvisible, new Set([0, 1])));

  const multiline = paragraph("第一行\n\n第二行", 30);
  const zeroRectNode: MeasuredTextNode = { data: "第一行\n\n第二行", measureRects: () => [] };
  assert.deepEqual(measureLinesFromTextNodes([zeroRectNode], multiline), [
    { start: 30, end: 33, quote: "第一行" },
    { start: 33, end: 36, quote: "第二行" },
  ]);

  const mismatchedNode = wrappedNode("别的内容", () => 0);
  assert.deepEqual(measureLinesFromTextNodes([mismatchedNode], multiline), fallbackParagraphLines(multiline));

  const singleLine = paragraph("单行内容", 12);
  assert.deepEqual(measureParagraphLines(null, singleLine), [{ start: 12, end: 16, quote: "单行内容" }]);
  assert.deepEqual(resolveParagraphLines(multiline, [{ start: 0, end: 1, quote: "错" }]), fallbackParagraphLines(multiline));
});

test("measureParagraphLines reads DOM text nodes through Range geometry", () => {
  const p = paragraph("第一行第二行", 7);
  const textA = { nodeType: 3, data: "第一行", firstChild: null, nextSibling: null };
  const textB = { nodeType: 3, data: "第二行", firstChild: null, nextSibling: null };
  const span = { nodeType: 1, firstChild: textB, nextSibling: null };
  (textA as { nextSibling: unknown }).nextSibling = span;
  let currentNode: unknown = null;
  const fakeDoc = {
    createRange() {
      return {
        setStart(node: unknown) {
          currentNode = node;
        },
        setEnd() {},
        getClientRects() {
          return [currentNode === textA ? rectForLine(0) : rectForLine(1)];
        },
      };
    },
  };
  const root = { nodeType: 1, firstChild: textA, nextSibling: null, ownerDocument: fakeDoc } as unknown as Element;
  assert.deepEqual(measureParagraphLines(root, p), [
    { start: 7, end: 10, quote: "第一行" },
    { start: 10, end: 13, quote: "第二行" },
  ]);
});

test("multiline chooser selects lines, refines only one line to graphemes, and restores prior line selections on return", () => {
  const p = paragraph("Alpha beta\nGamma delta\nEpsilon", 100);
  const lines = fallbackParagraphLines(p);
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
  const lines = fallbackParagraphLines(p);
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
  const nextLines = fallbackParagraphLines(nextParagraph);
  const fresh = createChooserState(nextLines);
  assert.equal(fresh.kind, "lines");
  assert.equal(fresh.selectedLines.size, 0);
});
