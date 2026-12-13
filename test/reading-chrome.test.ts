import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { canSelectParagraphText, clearParagraph, clickParagraphChrome, clickSurfaceChrome, dismissParagraph, closeChrome, savedHighlightChrome, deletedHighlightChrome, enterSplitChrome, paragraphToolsTop, type ReadingChrome } from "../src/reader/chrome.ts";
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

test("a single tap on text or a mark shows the dock and selects the paragraph", () => {
  for (const target of [selection, { ...selection, highlightId: "mark" }]) {
    const revealed = clickParagraphChrome(closeChrome(), target);
    assert.deepEqual(revealed, { dockVisible: true, selection: target, depth: "paragraph" });
    assert.deepEqual(clickSurfaceChrome(revealed), initial);
  }
  assert.deepEqual(clickSurfaceChrome(initial), closeChrome());
});

test("clearing paragraph actions keeps the dock and a completed write cannot reopen them", () => {
  const focused = clickParagraphChrome(closeChrome(), selection);
  const cleared = clearParagraph(focused);
  assert.deepEqual(cleared, initial);
  assert.equal(savedHighlightChrome(cleared, { id: "first", field: selection.field, start: 0, end: 6 }), cleared);
  assert.equal(deletedHighlightChrome(cleared, "first"), cleared);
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
  assert.deepEqual(clickParagraphChrome(closed, selection), { dockVisible: true, selection, depth: "paragraph" });
});

const reading = { top: 40, bottom: 400 };
const toolbarHeight = 52;

test("paragraph tools float below a visible paragraph with a gap", () => {
  assert.equal(paragraphToolsTop({ top: 154, bottom: 270 }, reading, toolbarHeight), 278);
});

test("paragraph tools flip above a paragraph near the bottom of the reading area", () => {
  assert.equal(paragraphToolsTop({ top: 290, bottom: 370 }, reading, toolbarHeight), 230);
});

test("paragraph tools stay in bounds without covering a tap in a long paragraph", () => {
  const paragraph = { top: -100, bottom: 600 };
  assert.equal(paragraphToolsTop(paragraph, reading, toolbarHeight, { offsetY: 280, lineHeight: 30 }), 218);
  assert.equal(paragraphToolsTop(paragraph, reading, toolbarHeight, { offsetY: 158, lineHeight: 30 }), 96);
  assert.equal(paragraphToolsTop(paragraph, reading, toolbarHeight), 340);
});

test("a newly revealed dock cannot hide the controls for a tap at the bottom edge", () => {
  assert.equal(paragraphToolsTop({ top: 401, bottom: 435 }, reading, toolbarHeight, { offsetY: 12, lineHeight: 30 }), 340);
});

test("paragraph tools hide when the selected paragraph has left the reading area", () => {
  assert.equal(paragraphToolsTop({ top: -30, bottom: 40 }, reading, toolbarHeight), null);
  assert.equal(paragraphToolsTop({ top: 400, bottom: 490 }, reading, toolbarHeight), null);
});

test("holding text opens the chooser directly and closing restores the previous tools", () => {
  for (const before of [closeChrome(), initial, clickParagraphChrome(initial, other), clickParagraphChrome(initial, selection)]) {
    const split = enterSplitChrome(before, selection);
    assert.equal(split.depth, "split");
    assert.equal(split.selection, selection);
    assert.equal(enterSplitChrome(split, other), split);
    assert.deepEqual(dismissParagraph(split), before);
  }
});

test("clicking a different paragraph replaces the selection and leaves split", () => {
  const split = enterSplitChrome(clickParagraphChrome(initial, selection), selection);
  assert.deepEqual(clickParagraphChrome(split, other), { dockVisible: true, selection: other, depth: "paragraph" });
});

test("a click stays on the whole paragraph until split, and switching paragraphs starts over", () => {
  const selected = clickParagraphChrome(initial, selection);
  assert.equal(selected.dockVisible && selected.depth, "paragraph");

  const split = enterSplitChrome(selected, selection);
  assert.equal(split.depth, "split");
  assert.equal(enterSplitChrome(split, selection), split);

  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.equal(enterSplitChrome(selected, marked), selected);
  assert.equal(enterSplitChrome(selected, emptySelection), selected);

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
