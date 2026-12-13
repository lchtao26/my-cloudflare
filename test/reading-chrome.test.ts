import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { canSelectParagraphText, clickParagraphChrome, clickSurfaceChrome, closeChrome, savedHighlightChrome, deletedHighlightChrome, enterSplitChrome, type ReadingChrome } from "../src/reader/chrome.ts";
import { chooserLeftAction, chooserReturnFocusIndex, createChooserState, refineLineChoice, refineSentenceChoice, resolveParagraphLines, returnToParentChoice, toggleLineChoice, toggleSentenceChoice } from "../src/reader/paragraph-lines.ts";

const initial: ReadingChrome = { dockVisible: true, selection: null, depth: "paragraph" };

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
  assert.deepEqual(clickParagraphChrome(initial, selection), { dockVisible: true, selection, depth: "paragraph" });
});

test("clicking the selected paragraph dismisses its actions", () => {
  assert.deepEqual(clickParagraphChrome({ dockVisible: true, selection, depth: "paragraph" }, selection), initial);
  assert.deepEqual(clickParagraphChrome({ dockVisible: true, selection: null, depth: "paragraph" }, selection), { dockVisible: true, selection, depth: "paragraph" });
});

test("clicking the same paragraph with a different highlight state switches selection instead of closing", () => {
  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.deepEqual(clickParagraphChrome({ dockVisible: true, selection, depth: "paragraph" }, marked), { dockVisible: true, selection: marked, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome({ dockVisible: true, selection: marked, depth: "paragraph" }, selection), { dockVisible: true, selection, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome({ dockVisible: true, selection: marked, depth: "paragraph" }, marked), initial);
});

test("the dock toggles independently of paragraph selection", () => {
  const selected = clickParagraphChrome(initial, selection);
  const hidden = clickSurfaceChrome(selected);
  assert.deepEqual(hidden, { dockVisible: false, selection, depth: "paragraph" });
  assert.deepEqual(clickSurfaceChrome(hidden), selected);
  assert.deepEqual(clickParagraphChrome(hidden, selection), closeChrome());
  assert.deepEqual(clickSurfaceChrome(enterSplitChrome(selected, selection)), initial);
});

test("saving and removing a highlight updates only the still selected paragraph", () => {
  const selected = clickParagraphChrome(initial, selection);
  const mark = { id: "mark-1", field: selection.field, start: 0, end: 6 };
  const marked = savedHighlightChrome(selected, mark);
  assert.equal(marked.selection?.highlightId, mark.id);
  assert.deepEqual(deletedHighlightChrome(marked, mark.id), selected);
  assert.equal(deletedHighlightChrome(marked, "other"), marked);
  const switched = clickParagraphChrome(selected, other);
  assert.equal(savedHighlightChrome(switched, mark), switched);
  assert.equal(savedHighlightChrome(selected, { ...mark, end: 5 }), selected);
  assert.equal(savedHighlightChrome(initial, mark), initial);
});

test("canSelectParagraphText allows only plain non-empty paragraphs", () => {
  assert.equal(canSelectParagraphText(selection), true);
  assert.equal(canSelectParagraphText(null), false);
  assert.equal(canSelectParagraphText({ ...selection, highlightId: "mark" }), false);
  assert.equal(canSelectParagraphText(emptySelection), false);
});

test("closing chrome drops paragraph selection before opening again", () => {
  const closed: ReadingChrome = closeChrome();
  assert.deepEqual(closed, { dockVisible: false, selection: null, depth: "paragraph" });
  assert.deepEqual(clickSurfaceChrome(closed), { dockVisible: true, selection: null, depth: "paragraph" });
  assert.deepEqual(clickParagraphChrome(closed, selection), { dockVisible: false, selection, depth: "paragraph" });
});

test("a hold splits only the plain paragraph that is already selected", () => {
  const sibling: ParagraphSelection = {
    field: "translation",
    paragraph: { parts: [{ text: "另一段" }], quote: "另一段", start: 6, end: 9 },
    highlightId: null,
  };
  const closed = closeChrome();
  const surface = clickSurfaceChrome(closed);
  const selected = clickParagraphChrome(surface, selection);
  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  const markedChrome = clickParagraphChrome(closed, marked);

  assert.equal(enterSplitChrome(closed, selection), closed);
  assert.equal(enterSplitChrome(surface, selection), surface);
  assert.equal(enterSplitChrome(selected, sibling), selected);
  assert.equal(enterSplitChrome(selected, other), selected);
  assert.equal(enterSplitChrome(markedChrome, selection), markedChrome);
  assert.equal(enterSplitChrome(markedChrome, marked), markedChrome);

  const split = enterSplitChrome(selected, selection);
  assert.deepEqual(split, { dockVisible: true, selection, depth: "split" });
  assert.equal(enterSplitChrome(split, selection), split);
  assert.equal(enterSplitChrome(split, sibling), split);
  assert.deepEqual(clickParagraphChrome(split, sibling), { dockVisible: true, selection: sibling, depth: "paragraph" });
});

test("clicking a different paragraph replaces the selection and leaves split", () => {
  const split = enterSplitChrome(clickParagraphChrome(initial, selection), selection);
  assert.deepEqual(clickParagraphChrome(split, other), { dockVisible: true, selection: other, depth: "paragraph" });
});

test("a click stays on the whole paragraph until split, and switching paragraphs starts over", () => {
  const selected = clickParagraphChrome(initial, selection);
  assert.equal(selected.dockVisible && selected.depth, "paragraph");

  const split = enterSplitChrome(selected, selection);
  assert.deepEqual(split, { dockVisible: true, selection, depth: "split" });
  assert.equal(enterSplitChrome(split, selection), split);

  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.equal(enterSplitChrome(selected, marked), selected);
  assert.equal(enterSplitChrome(selected, emptySelection), selected);
  const closed = closeChrome();
  assert.equal(enterSplitChrome(closed, selection), closed);

  const lines = resolveParagraphLines(selection.paragraph);
  let chooser = createChooserState(lines);
  assert.equal(chooser.kind, "lines");
  assert.equal(chooserLeftAction(chooser), "close");
  chooser = toggleLineChoice(chooser, 0, lines.length);
  chooser = refineLineChoice(chooser, lines, 1);
  assert.equal(chooser.kind, "chars");
  assert.equal(chooserLeftAction(chooser), "back");
  const restored = returnToParentChoice(chooser);
  assert.equal(restored.kind, "lines");
  if (restored.kind !== "lines") assert.fail("expected lines");
  assert.deepEqual([...restored.selectedLines], [0]);

  const next = clickParagraphChrome(split, other);
  assert.equal(next.dockVisible && next.depth, "paragraph");
  assert.equal(createChooserState(resolveParagraphLines(other.paragraph)).kind, "chars");
  assert.deepEqual(clickParagraphChrome(split, selection), initial);
});

test("chooser drills from lines through sentences to characters and restores each parent", () => {
  const rich: ParagraphSelection = {
    field: "translation",
    paragraph: { parts: [{ text: "甲。乙。\n丙" }], quote: "甲。乙。\n丙", start: 0, end: 5 },
    highlightId: null,
  };
  const lines = resolveParagraphLines(rich.paragraph);
  assert.equal(lines.length, 2);

  let chooser = createChooserState(lines);
  assert.equal(chooser.kind, "lines");
  chooser = toggleLineChoice(chooser, 1, lines.length);
  chooser = refineLineChoice(chooser, lines, 0);
  assert.equal(chooser.kind, "sentences");
  assert.equal(chooserLeftAction(chooser), "back");
  if (chooser.kind !== "sentences") assert.fail("expected sentences");
  chooser = toggleSentenceChoice(chooser, 0);
  chooser = refineSentenceChoice(chooser, 1);
  assert.equal(chooser.kind, "chars");
  assert.equal(chooserLeftAction(chooser), "back");
  assert.equal(chooserReturnFocusIndex(chooser), 1);

  let parent = returnToParentChoice(chooser);
  assert.equal(parent.kind, "sentences");
  if (parent.kind !== "sentences") assert.fail("expected sentences");
  assert.deepEqual([...parent.selectedSentences], [0]);
  assert.equal(chooserLeftAction(parent), "back");
  parent = returnToParentChoice(parent);
  assert.equal(parent.kind, "lines");
  if (parent.kind !== "lines") assert.fail("expected lines");
  assert.deepEqual([...parent.selectedLines], [1]);

  let skipped = createChooserState(lines);
  skipped = refineLineChoice(skipped, lines, 1);
  assert.equal(skipped.kind, "chars");
  assert.equal(skipped.kind === "chars" ? skipped.parent?.kind : "", "lines");
  assert.equal(returnToParentChoice(skipped).kind, "lines");
});
