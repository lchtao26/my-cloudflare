import assert from "node:assert/strict";
import test from "node:test";
import type { ReaderParagraph } from "../src/reader/data.ts";
import { explanationMarkdown, type MarkdownNode } from "../src/reader/explanation-markdown.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";
import {
  chooserCanShowOriginal,
  chooserLeftAction,
  chooserOriginalScope,
  chooserReturnFocusIndex,
  chooserSubmit,
  createChooserState,
  formatMatchedOriginalUnits,
  mergeSelectedLines,
  refineLineChoice,
  refineSentenceChoice,
  resolveLineSentences,
  resolveOriginalUnits,
  resolveParagraphLines as paragraphLines,
  returnToParentChoice,
  toggleCharChoice,
  toggleLineChoice,
  toggleSentenceChoice,
  type ChooserState,
  type LinesSnapshot,
  type ParagraphSentence,
  type SentencesSnapshot,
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
  if (state.kind !== "chars" || state.parent === null || state.parent.kind !== "lines") assert.fail("expected chars under lines");
  assert.deepEqual(state.target, lines[1]);
  assert.equal(state.parent.focusIndex, 1);
  assert.deepEqual([...state.parent.selectedLines], [0, 2]);
  assert.equal(chooserReturnFocusIndex(state), 1);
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

  const restored = returnToParentChoice(state);
  assert.equal(restored.kind, "lines");
  assert.equal(chooserLeftAction(restored), "close");
  if (restored.kind !== "lines") assert.fail("expected lines");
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
  if (state.kind !== "chars") assert.fail("expected chars");
  assert.equal(state.parent, null);
  assert.equal(chooserLeftAction(state), "close");
  assert.equal(chooserReturnFocusIndex(state), null);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "paragraph" });
  assert.equal(returnToParentChoice(state), state);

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

function assertParent(state: ChooserState, kind: LinesSnapshot["kind"] | SentencesSnapshot["kind"] | null) {
  const parent = state.kind === "lines" ? null : state.parent;
  assert.equal(parent?.kind ?? null, kind);
}

function assertSentenceQuotes(quote: string, expected: string[], start = 0) {
  const line = paragraphLines(paragraph(quote, start))[0]!;
  const sentences: ParagraphSentence[] = resolveLineSentences(line);
  assert.deepEqual(
    sentences.map(sentence => sentence.quote),
    expected,
    quote,
  );
  if (expected.length <= 1) {
    assert.deepEqual(sentences, [line]);
    assert.equal(sentences[0], line);
    return;
  }
  assert.equal(sentences[0]!.start, line.start);
  assert.equal(sentences[sentences.length - 1]!.end, line.end);
  let covered = 0;
  for (let index = 0; index < sentences.length; index += 1) {
    const sentence = sentences[index]!;
    const previous = sentences[index - 1];
    assert.equal(sentence.start, previous ? previous.end : line.start);
    assert.ok(sentence.end > sentence.start);
    assert.equal(canonicalText(sentence.quote).length, sentence.end - sentence.start);
    assert.equal(/^\s|\s$/.test(sentence.quote), false);
    assert.equal(LONE_SURROGATE.test(canonicalText(sentence.quote)), false);
    assert.equal(line.quote.includes(sentence.quote), true);
    covered += sentence.end - sentence.start;
  }
  assert.equal(covered, line.end - line.start);
}

test("resolveLineSentences splits CJK punctuation, closers, and quoted sentences", () => {
  assert.deepEqual(resolveLineSentences({ start: 4, end: 4, quote: "" }), []);
  const broken = { start: 0, end: 5, quote: "甲。乙。" };
  assert.equal(resolveLineSentences(broken)[0], broken);

  const cases: Array<[string, string[]]> = [
    ["只有一句。", ["只有一句。"]],
    ["没有句号", ["没有句号"]],
    ["他说：“第一句。第二句。”然后走了。", ["他说：“第一句。", "第二句。”", "然后走了。"]],
    ["第一句。“第二句。”然后。", ["第一句。", "“第二句。”", "然后。"]],
    ['第一句。"第二句。"', ["第一句。", '"第二句。"']],
    ['他说"第一句。"下一句', ['他说"第一句。"', "下一句"]],
    ["真的？！然后走了。", ["真的？！", "然后走了。"]],
    ["第一句……第二句。", ["第一句……", "第二句。"]],
    ["你好，世界！下一句。", ["你好，世界！", "下一句。"]],
    ["注意：这里，还有、以及。下一句。", ["注意：这里，还有、以及。", "下一句。"]],
    ["先说；再说。", ["先说；", "再说。"]],
    ["真的？Next。", ["真的？", "Next。"]],
    ["结束。（下一句。）再来。", ["结束。", "（下一句。）", "再来。"]],
    ["第一句。”）然后。", ["第一句。”）", "然后。"]],
    ["Hello, world: still one. Next, please.", ["Hello, world: still one.", "Next, please."]],
    ["Hello. World! Yes? Wait; done.", ["Hello.", "World!", "Yes?", "Wait;", "done."]],
    ["Wait... What? Really.", ["Wait...", "What?", "Really."]],
    ["...and then it stopped. Really.", ["...and then it stopped.", "Really."]],
    ["hello...world", ["hello...world"]],
    ["hello.. World stays. Next.", ["hello.. World stays.", "Next."]],
    ["See 1..10 and ../foo then stop. Next.", ["See 1..10 and ../foo then stop.", "Next."]],
    ["3.14 and v1.2 and example.com and a@b.com stay. Next.", ["3.14 and v1.2 and example.com and a@b.com stay.", "Next."]],
    ["https://example.com/p?a=1;b=2 stays whole. Next.", ["https://example.com/p?a=1;b=2 stays whole.", "Next."]],
    ["Hello!World stays. Next.", ["Hello!World stays.", "Next."]],
    ["Wait;go on.", ["Wait;go on."]],
    ["Wait; go on. Next?", ["Wait;", "go on.", "Next?"]],
    ["Don't stop. Go on.", ["Don't stop.", "Go on."]],
    ["He said 'Stop.' Then.", ["He said 'Stop.'", "Then."]],
    ['Say "Stop.") Go.', ['Say "Stop.")', "Go."]],
    ['He said "Stop.""Go."', ['He said "Stop."', '"Go."']],
    ["Dr. Smith met Mr. Doe in the U.S. yesterday. Next.", ["Dr. Smith met Mr. Doe in the U.S. yesterday.", "Next."]],
    ["J. K. Rowling wrote it. A. Smith left. Next.", ["J. K. Rowling wrote it.", "A. Smith left.", "Next."]],
    ["Set x. Next.", ["Set x.", "Next."]],
    ["Node.js. Next.", ["Node.js.", "Next."]],
    ["e.g. this one. i.e. that. Next.", ["e.g. this one.", "i.e. that.", "Next."]],
    ["1. First. Second.", ["1. First.", "Second."]],
    ["Ph.D. students left. Next.", ["Ph.D. students left.", "Next."]],
    ["Meet at 9 a.m. or 5 p.m. today. Next.", ["Meet at 9 a.m. or 5 p.m. today.", "Next."]],
    ["See the U.K. and the U.S.A. now. Next.", ["See the U.K. and the U.S.A. now.", "Next."]],
    ["Jan. 1 was cold. May. Next.", ["Jan. 1 was cold.", "May.", "Next."]],
    ["Really?! Yes.", ["Really?!", "Yes."]],
    ["Stop!! Go.", ["Stop!!", "Go."]],
    ["Wait...？！然后。", ["Wait...？！", "然后。"]],
    ["Hello  world. Next.", ["Hello  world.", "Next."]],
  ];
  for (const [quote, expected] of cases) assertSentenceQuotes(quote, expected);
});

test("sentence offsets keep Unicode canonical widths and merge whitespace only between selected sentences", () => {
  assertSentenceQuotes("好😀。下一句。", ["好😀。", "下一句。"], 8);
  const emoji = paragraph("好😀。下一句。", 8);
  const emojiSentences = resolveLineSentences(paragraphLines(emoji)[0]!);
  assert.deepEqual(emojiSentences, [
    { start: 8, end: 12, quote: "好😀。" },
    { start: 12, end: 16, quote: "下一句。" },
  ]);

  assertSentenceQuotes("甲👨‍👩‍👧乙。丙。", ["甲👨‍👩‍👧乙。", "丙。"], 3);
  const family = resolveLineSentences(paragraphLines(paragraph("甲👨‍👩‍👧乙。丙。", 3))[0]!);
  assert.equal(family[0]!.end - family[0]!.start, canonicalText("甲👨‍👩‍👧乙。").length);
  assert.equal(LONE_SURROGATE.test(family[0]!.quote), false);

  const english = paragraph("Alpha. Beta. Gamma.", 50);
  const englishSentences = resolveLineSentences(paragraphLines(english)[0]!);
  assert.deepEqual(englishSentences, [
    { start: 50, end: 56, quote: "Alpha." },
    { start: 56, end: 61, quote: "Beta." },
    { start: 61, end: 67, quote: "Gamma." },
  ]);
  assert.deepEqual(mergeSelectedLines(english, englishSentences, new Set([0, 1])), [{ start: 50, end: 61, quote: "Alpha. Beta." }]);
  const englishDisjoint = mergeSelectedLines(english, englishSentences, new Set([0, 2]));
  assert.deepEqual(englishDisjoint, [
    { start: 50, end: 56, quote: "Alpha." },
    { start: 61, end: 67, quote: "Gamma." },
  ]);
  assertValidServerRanges(englishDisjoint);

  const cjk = paragraph("甲。 乙。 丙。", 20);
  const cjkSentences = resolveLineSentences(paragraphLines(cjk)[0]!);
  assert.deepEqual(cjkSentences, [
    { start: 20, end: 22, quote: "甲。" },
    { start: 22, end: 24, quote: "乙。" },
    { start: 24, end: 26, quote: "丙。" },
  ]);
  assert.deepEqual(mergeSelectedLines(cjk, cjkSentences, new Set([1, 0])), [{ start: 20, end: 24, quote: "甲。 乙。" }]);
  const cjkDisjoint = mergeSelectedLines(cjk, cjkSentences, new Set([0, 2]));
  assert.deepEqual(cjkDisjoint, [
    { start: 20, end: 22, quote: "甲。" },
    { start: 24, end: 26, quote: "丙。" },
  ]);
  assertValidServerRanges(cjkDisjoint);
});

test("multiline chooser walks lines, sentences, and characters, then restores both parent selections", () => {
  const p = paragraph("甲。乙！\n丙。\n丁", 30);
  const lines = paragraphLines(p);
  assert.deepEqual(lines, [
    { start: 30, end: 34, quote: "甲。乙！" },
    { start: 34, end: 36, quote: "丙。" },
    { start: 36, end: 37, quote: "丁" },
  ]);

  let state = createChooserState(lines);
  assert.equal(state.kind, "lines");
  assert.equal(chooserLeftAction(state), "close");
  assertParent(state, null);
  state = toggleLineChoice(state, 0, lines.length);
  state = toggleLineChoice(state, 2, lines.length);
  state = refineLineChoice(state, lines, 0);
  assert.equal(state.kind, "sentences");
  if (state.kind !== "sentences" || state.parent === null || state.parent.kind !== "lines") assert.fail("expected sentences under lines");
  assert.deepEqual(
    state.sentences.map(sentence => sentence.quote),
    ["甲。", "乙！"],
  );
  assert.deepEqual([...state.parent.selectedLines], [0, 2]);
  assert.equal(state.parent.focusIndex, 0);
  assert.equal(chooserLeftAction(state), "back");
  assert.equal(chooserReturnFocusIndex(state), 0);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "disabled" });

  state = toggleSentenceChoice(state, 1);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "ranges", ranges: [{ start: 32, end: 34, quote: "乙！" }] });
  assert.equal(toggleSentenceChoice(state, 9), state);
  assert.equal(toggleLineChoice(state, 0, lines.length), state);

  state = refineSentenceChoice(state, 0);
  assert.equal(state.kind, "chars");
  if (state.kind !== "chars" || state.parent === null || state.parent.kind !== "sentences") assert.fail("expected chars under sentences");
  assert.deepEqual(state.target, { start: 30, end: 32, quote: "甲。" });
  assert.deepEqual([...state.parent.selectedSentences], [1]);
  assert.equal(state.parent.focusIndex, 0);
  assert.equal(state.parent.parent?.kind, "lines");
  assert.equal(chooserLeftAction(state), "back");
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "disabled" });
  state = toggleCharChoice(state, 0, 2);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "ranges", ranges: [{ start: 30, end: 31, quote: "甲" }] });

  const sentences = returnToParentChoice(state);
  assert.equal(sentences.kind, "sentences");
  if (sentences.kind !== "sentences") assert.fail("expected sentences");
  assert.deepEqual([...sentences.selectedSentences], [1]);
  assert.equal(chooserLeftAction(sentences), "back");
  const linesState = returnToParentChoice(sentences);
  assert.equal(linesState.kind, "lines");
  if (linesState.kind !== "lines") assert.fail("expected lines");
  assert.deepEqual([...linesState.selectedLines], [0, 2]);
  assert.equal(chooserLeftAction(linesState), "close");
  assert.equal(returnToParentChoice(linesState), linesState);
});

test("a one-sentence line skips the sentence layer and returns straight to lines", () => {
  const p = paragraph("甲。乙！\n丙。\n丁", 30);
  const lines = paragraphLines(p);
  let state = createChooserState(lines);
  state = toggleLineChoice(state, 2, lines.length);
  state = refineLineChoice(state, lines, 1);
  assert.equal(state.kind, "chars");
  if (state.kind !== "chars" || state.parent === null || state.parent.kind !== "lines") assert.fail("expected chars under lines");
  assert.deepEqual(state.target, lines[1]);
  assert.equal(chooserLeftAction(state), "back");
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "disabled" });
  assert.equal(chooserReturnFocusIndex(state), 1);
  assert.equal(refineSentenceChoice(state, 0), state);
  const restored = returnToParentChoice(state);
  assert.equal(restored.kind, "lines");
  if (restored.kind !== "lines") assert.fail("expected lines");
  assert.deepEqual([...restored.selectedLines], [2]);
  assert.equal(chooserLeftAction(restored), "close");
});

test("a single multi-sentence line opens on sentences and returns there from characters", () => {
  const p = paragraph("甲。乙。", 8);
  const lines = paragraphLines(p);
  assert.equal(lines.length, 1);
  let state = createChooserState(lines);
  assert.equal(state.kind, "sentences");
  if (state.kind !== "sentences") assert.fail("expected sentences");
  assert.equal(state.parent, null);
  assertParent(state, null);
  assert.equal(chooserLeftAction(state), "close");
  assert.equal(chooserReturnFocusIndex(state), null);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "paragraph" });
  assert.equal(returnToParentChoice(state), state);

  state = toggleSentenceChoice(state, 1);
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "ranges", ranges: [{ start: 10, end: 12, quote: "乙。" }] });
  const chars = refineSentenceChoice(state, 0);
  assert.equal(chars.kind, "chars");
  if (chars.kind !== "chars" || chars.parent === null || chars.parent.kind !== "sentences") assert.fail("expected chars under sentences");
  assert.equal(chars.parent.parent, null);
  assert.equal(chooserLeftAction(chars), "back");
  assert.deepEqual(chooserSubmit(chars, p, lines), { kind: "disabled" });
  assert.equal(chooserReturnFocusIndex(chars), 0);
  const back = returnToParentChoice(chars);
  assert.equal(back.kind, "sentences");
  if (back.kind !== "sentences") assert.fail("expected sentences");
  assert.deepEqual([...back.selectedSentences], [1]);
  assert.equal(chooserLeftAction(back), "close");
  assert.deepEqual(chooserSubmit(back, p, lines), { kind: "ranges", ranges: [{ start: 10, end: 12, quote: "乙。" }] });
});

test("a single sentence with terminal punctuation skips both lists and submits the paragraph", () => {
  const p = paragraph("只有一句。", 4);
  const lines = paragraphLines(p);
  const state = createChooserState(lines);
  assert.equal(state.kind, "chars");
  if (state.kind !== "chars") assert.fail("expected chars");
  assert.equal(state.parent, null);
  assert.deepEqual(state.target, lines[0]);
  assert.equal(chooserLeftAction(state), "close");
  assert.deepEqual(chooserSubmit(state, p, lines), { kind: "paragraph" });
  assert.equal(returnToParentChoice(state), state);
});

test("original text is offered for lines and sentences, including a drilled-in sentence list, and omitted for characters", () => {
  const multi = paragraph("甲。乙！\n丙。\n丁", 30);
  const lines = paragraphLines(multi);
  let state = createChooserState(lines);
  assert.equal(state.kind, "lines");
  assert.equal(chooserCanShowOriginal(state), true);
  assert.equal(chooserOriginalScope(state, chooserSubmit(state, multi, lines)), "paragraph");
  state = toggleLineChoice(state, 2, lines.length);
  assert.equal(chooserOriginalScope(state, chooserSubmit(state, multi, lines)), "lines");

  let drilled = refineLineChoice(createChooserState(lines), lines, 0);
  assert.equal(drilled.kind, "sentences");
  assert.equal(chooserCanShowOriginal(drilled), true);
  assert.equal(chooserOriginalScope(drilled, chooserSubmit(drilled, multi, lines)), null);
  drilled = toggleSentenceChoice(drilled, 1);
  assert.equal(chooserOriginalScope(drilled, chooserSubmit(drilled, multi, lines)), "sentences");

  const entry = paragraph("甲。乙。", 8);
  const entryLines = paragraphLines(entry);
  let sentences = createChooserState(entryLines);
  assert.equal(sentences.kind, "sentences");
  assert.equal(chooserCanShowOriginal(sentences), true);
  assert.equal(chooserOriginalScope(sentences, chooserSubmit(sentences, entry, entryLines)), "paragraph");
  sentences = toggleSentenceChoice(sentences, 0);
  assert.equal(chooserOriginalScope(sentences, chooserSubmit(sentences, entry, entryLines)), "sentences");

  const charsParagraph = paragraph("只有一句。", 4);
  const charsLines = paragraphLines(charsParagraph);
  const chars = createChooserState(charsLines);
  assert.equal(chars.kind, "chars");
  assert.equal(chooserCanShowOriginal(chars), false);
  assert.equal(chooserOriginalScope(chars, chooserSubmit(chars, charsParagraph, charsLines)), null);

  let drilledChars = refineLineChoice(createChooserState(lines), lines, 1);
  assert.equal(drilledChars.kind, "chars");
  assert.equal(chooserCanShowOriginal(drilledChars), false);
  assert.equal(chooserOriginalScope(drilledChars, chooserSubmit(drilledChars, multi, lines)), null);
  drilledChars = toggleCharChoice(drilledChars, 0, 2);
  assert.equal(chooserSubmit(drilledChars, multi, lines).kind, "ranges");
  assert.equal(chooserCanShowOriginal(drilledChars), false);
  assert.equal(chooserOriginalScope(drilledChars, chooserSubmit(drilledChars, multi, lines)), null);
});

test("original units follow lines, fall back to sentences on one line, and keep each sentence's line", () => {
  const list = markdownParagraph("- 第一项\n- 第二项\n- 第三项", "第一项第二项第三项", 20);
  const lineUnits = resolveOriginalUnits(list, "lines");
  assert.deepEqual(
    lineUnits.map(unit => ({ quote: unit.quote, lineIndex: unit.lineIndex })),
    [
      { quote: "第一项", lineIndex: 0 },
      { quote: "第二项", lineIndex: 1 },
      { quote: "第三项", lineIndex: 2 },
    ],
  );

  const oneLine = paragraph("First. Second. Third.", 50);
  assert.equal(paragraphLines(oneLine).length, 1);
  assert.deepEqual(
    resolveOriginalUnits(oneLine, "lines").map(unit => ({ quote: unit.quote, lineIndex: unit.lineIndex })),
    [
      { quote: "First.", lineIndex: 0 },
      { quote: "Second.", lineIndex: 0 },
      { quote: "Third.", lineIndex: 0 },
    ],
  );

  const mixed = paragraph("甲。乙！\n丙。丁。", 0);
  assert.deepEqual(
    resolveOriginalUnits(mixed, "sentences").map(unit => ({ quote: unit.quote, lineIndex: unit.lineIndex })),
    [
      { quote: "甲。", lineIndex: 0 },
      { quote: "乙！", lineIndex: 0 },
      { quote: "丙。", lineIndex: 1 },
      { quote: "丁。", lineIndex: 1 },
    ],
  );
});

test("matched original units keep spaces inside a line and break distinct lines", () => {
  const english = paragraph("First. Second. Third.", 50);
  const units = resolveOriginalUnits(english, "sentences");
  assert.equal(formatMatchedOriginalUnits(english, units, [1]), "Second.");
  assert.equal(formatMatchedOriginalUnits(english, units, [0, 1]), "First. Second.");
  assert.equal(formatMatchedOriginalUnits(english, units, [2, 0]), "First.\nThird.");
  assert.equal(formatMatchedOriginalUnits(english, units, [0, 0, 1, 99, -1, 1.5]), "First. Second.");
  assert.equal(formatMatchedOriginalUnits(english, units, []), "");

  const list = markdownParagraph("- 第一项\n- 第二项\n- 第三项", "第一项第二项第三项", 20);
  const lineUnits = resolveOriginalUnits(list, "lines");
  assert.equal(formatMatchedOriginalUnits(list, lineUnits, [0, 1]), "第一项\n第二项");
  assert.equal(formatMatchedOriginalUnits(list, lineUnits, [0, 2]), "第一项\n第三项");
});
