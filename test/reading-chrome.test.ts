import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { clearSelection, clickHighlightChrome, clickSurfaceChrome, closeChrome, escapeChrome, highlightTarget, holdParagraphChrome, matchingHighlight, type ReadingChrome } from "../src/reader/chrome.ts";
import type { ReaderArticle } from "../src/reader/data.ts";

const initial: ReadingChrome = { dockVisible: true, selection: null };
const selection: ParagraphSelection = {
  field: "translation",
  paragraph: { parts: [{ text: "第一行\n第二行" }], quote: "第一行\n第二行", start: 0, end: 6 },
};

test("surface taps only toggle the dock and clear any login prompt", () => {
  const hidden = clickSurfaceChrome(initial);
  assert.deepEqual(hidden, { dockVisible: false, selection: null });
  assert.deepEqual(clickSurfaceChrome(hidden), initial);
  assert.deepEqual(clickSurfaceChrome(holdParagraphChrome(hidden, selection)), initial);
});

test("holding text opens the chooser and dismissing it restores the dock", () => {
  for (const before of [closeChrome(), initial]) {
    const held = holdParagraphChrome(before, selection);
    assert.deepEqual(held, { dockVisible: before.dockVisible, selection: { kind: "paragraph", ...selection } });
    assert.deepEqual(clearSelection(held), before);
  }
});

test("tapping a saved highlight opens, switches or dismisses its tools without changing the dock", () => {
  const first = { element: {} as HTMLElement, y: 100 };
  const next = { element: {} as HTMLElement, y: 200 };
  for (const before of [closeChrome(), initial]) {
    const opened = clickHighlightChrome(before, "first", first);
    assert.deepEqual(opened, { dockVisible: before.dockVisible, selection: { kind: "highlight", id: "first", anchor: first } });
    assert.deepEqual(clickHighlightChrome(opened, "second", next), { dockVisible: before.dockVisible, selection: { kind: "highlight", id: "second", anchor: next } });
    assert.deepEqual(clickHighlightChrome(opened, "first", next), before);
    assert.deepEqual(escapeChrome(opened), before);
    assert.deepEqual(clearSelection(opened), before);
    assert.deepEqual(clickSurfaceChrome(opened), clickSurfaceChrome(before));
    assert.deepEqual(holdParagraphChrome(opened, selection), holdParagraphChrome(before, selection));
  }
  assert.deepEqual(escapeChrome(initial), closeChrome());
});

test("a tapped id targets its complete text across split runs and paragraphs even when highlights overlap", () => {
  const article = {
    field: "translation",
    body: [
      { parts: [{ text: "甲 A " }, { text: "B" }], quote: "甲 A B", start: 0, end: 3 },
      { parts: [{ text: "第二行" }], quote: "第二行", start: 3, end: 6 },
    ],
    original: [{ parts: [{ text: "original" }], quote: "original", start: 0, end: 8 }],
    terms: [selection.paragraph],
    actions: {
      favorite: false,
      notionUrl: "",
      highlightsEnabled: true,
      unlocatedHighlights: [],
      highlights: [
        { id: "outer", field: "translation", start: 0, end: 6 },
        { id: "inner", field: "translation", start: 1, end: 5 },
        { id: "source", field: "original", start: 1, end: 5 },
        { id: "term", field: "terms", start: 1, end: 5 },
        { id: "partial", field: "translation", start: 3, end: 7 },
      ],
    },
  } satisfies Pick<ReaderArticle, "actions" | "field" | "body" | "original" | "terms">;
  assert.deepEqual(highlightTarget(article, "inner"), { id: "inner", field: "translation", range: { start: 1, end: 5, quote: "A B第二" } });
  assert.equal(highlightTarget(article, "source")?.range.quote, "rigi");
  assert.equal(highlightTarget(article, "term")?.range.quote, "一行\n第二");
  assert.equal(highlightTarget({ ...article, field: "original" }, "source")?.range.quote, "A B第二");
  assert.equal(highlightTarget(article, "partial"), undefined);
  assert.equal(highlightTarget(article, "missing"), undefined);
});

test("image-only paragraphs cannot open the chooser", () => {
  const paragraph = { parts: [{ image: "/image" }], quote: "", start: 6, end: 6 };
  assert.deepEqual(holdParagraphChrome(initial, { ...selection, paragraph }), initial);
});

test("only the current field and exact bounds identify a removable highlight", () => {
  const whole = { id: "whole", field: "translation", start: 0, end: 6 };
  const firstLine = { ...whole, id: "first", end: 3 };
  const otherField = { ...whole, field: "original", id: "other" };
  const marks = [otherField, firstLine, whole];
  const first = { start: 0, end: 3, quote: "第一行" };
  const last = { start: 5, end: 6, quote: "行" };
  assert.equal(matchingHighlight(selection, { kind: "paragraph" }, marks), whole);
  assert.equal(matchingHighlight(selection, { kind: "paragraph" }, [otherField, firstLine]), undefined);
  assert.equal(matchingHighlight(selection, { kind: "ranges", ranges: [first] }, marks), firstLine);
  assert.equal(matchingHighlight(selection, { kind: "ranges", ranges: [last] }, marks), undefined);
  assert.equal(matchingHighlight(selection, { kind: "ranges", ranges: [first, last] }, marks), undefined);
});
