import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { canSelectParagraphText, clickParagraphChrome, clickSurfaceChrome, closeChrome, enterSplitChrome, type ReadingChrome } from "../src/reader/chrome.ts";
import { chooserLeftAction, createChooserState, refineLineChoice, resolveParagraphLines, returnToLineChoices, toggleLineChoice } from "../src/reader/paragraph-lines.ts";

const selection: ParagraphSelection = {
  field: "translation",
  paragraph: { parts: [{ text: "第一行\n第二行" }], quote: "第一行\n第二行", start: 0, end: 6 },
  highlightId: null,
};

const emptySelection: ParagraphSelection = {
  field: "translation",
  paragraph: { parts: [{ image: "/img/1" }], quote: "", start: 6, end: 6 },
  highlightId: null,
};

const other: ParagraphSelection = {
  field: "original",
  paragraph: { parts: [{ text: "Second paragraph" }], quote: "Second paragraph", start: 6, end: 21 },
  highlightId: null,
};

test("clicking a paragraph selects it without splitting", () => {
  assert.deepEqual(clickParagraphChrome({ open: false }, selection), { open: true, selection, depth: "paragraph" });
});

test("clicking the selected paragraph dismisses its actions", () => {
  assert.deepEqual(clickParagraphChrome({ open: true, selection, depth: "paragraph" }, selection), { open: false });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: null, depth: "paragraph" }, selection), { open: true, selection, depth: "paragraph" });
});

test("clicking the same paragraph with a different highlight state switches selection instead of closing", () => {
  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.deepEqual(clickParagraphChrome({ open: true, selection, depth: "paragraph" }, marked), { open: true, selection: marked, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: marked, depth: "paragraph" }, selection), { open: true, selection, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: marked, depth: "paragraph" }, marked), { open: false });
});

test("clicking the reading surface opens controls without a paragraph and dismisses open chrome", () => {
  assert.deepEqual(clickSurfaceChrome({ open: false }), { open: true, selection: null, depth: "paragraph" });
  assert.deepEqual(clickSurfaceChrome({ open: true, selection, depth: "paragraph" }), { open: false });
  assert.deepEqual(clickSurfaceChrome({ open: true, selection: null, depth: "paragraph" }), { open: false });
  assert.deepEqual(clickSurfaceChrome({ open: true, selection, depth: "split" }), { open: false });
});

test("canSelectParagraphText allows only plain non-empty paragraphs", () => {
  assert.equal(canSelectParagraphText(selection), true);
  assert.equal(canSelectParagraphText(null), false);
  assert.equal(canSelectParagraphText({ ...selection, highlightId: "mark" }), false);
  assert.equal(canSelectParagraphText(emptySelection), false);
});

test("closing chrome drops paragraph selection before opening again", () => {
  const closed: ReadingChrome = closeChrome();
  assert.deepEqual(closed, { open: false });
  assert.deepEqual(clickSurfaceChrome(closed), { open: true, selection: null, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome(closed, selection), { open: true, selection, depth: "paragraph" });
});

test("a hold splits only the plain paragraph that is already selected", () => {
  const sibling: ParagraphSelection = {
    field: "translation",
    paragraph: { parts: [{ text: "另一段" }], quote: "另一段", start: 6, end: 9 },
    highlightId: null,
  };
  const closed: ReadingChrome = { open: false };
  const surface = clickSurfaceChrome(closed);
  const selected = clickParagraphChrome(closed, selection);
  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  const markedChrome = clickParagraphChrome(closed, marked);

  assert.equal(enterSplitChrome(closed, selection), closed);
  assert.equal(enterSplitChrome(surface, selection), surface);
  assert.equal(enterSplitChrome(selected, sibling), selected);
  assert.equal(enterSplitChrome(selected, other), selected);
  assert.equal(enterSplitChrome(markedChrome, selection), markedChrome);
  assert.equal(enterSplitChrome(markedChrome, marked), markedChrome);

  const split = enterSplitChrome(selected, selection);
  assert.deepEqual(split, { open: true, selection, depth: "split" });
  assert.equal(enterSplitChrome(split, selection), split);
  assert.equal(enterSplitChrome(split, sibling), split);
  assert.deepEqual(clickParagraphChrome(split, sibling), { open: true, selection: sibling, depth: "paragraph" });
});

test("clicking a different paragraph replaces the selection and leaves split", () => {
  const split = enterSplitChrome(clickParagraphChrome({ open: false }, selection), selection);
  assert.deepEqual(clickParagraphChrome(split, other), { open: true, selection: other, depth: "paragraph" });
});

test("a click stays on the whole paragraph until split, and switching paragraphs starts over", () => {
  const selected = clickParagraphChrome({ open: false }, selection);
  assert.equal(selected.open && selected.depth, "paragraph");

  const split = enterSplitChrome(selected, selection);
  assert.deepEqual(split, { open: true, selection, depth: "split" });
  assert.equal(enterSplitChrome(split, selection), split);

  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.equal(enterSplitChrome(selected, marked), selected);
  assert.equal(enterSplitChrome(selected, emptySelection), selected);
  const closed: ReadingChrome = { open: false };
  assert.equal(enterSplitChrome(closed, selection), closed);

  const lines = resolveParagraphLines(selection.paragraph);
  let chooser = createChooserState(lines);
  assert.equal(chooser.kind, "lines");
  assert.equal(chooserLeftAction(chooser), "close");
  chooser = toggleLineChoice(chooser, 0, lines.length);
  chooser = refineLineChoice(chooser, lines, 1);
  assert.equal(chooser.kind, "chars");
  assert.equal(chooserLeftAction(chooser), "back");
  const restored = returnToLineChoices(chooser);
  assert.equal(restored.kind, "lines");
  assert.deepEqual([...restored.selectedLines], [0]);

  const next = clickParagraphChrome(split, other);
  assert.equal(next.open && next.depth, "paragraph");
  assert.equal(createChooserState(resolveParagraphLines(other.paragraph)).kind, "chars");
  assert.deepEqual(clickParagraphChrome(split, selection), { open: false });
});
