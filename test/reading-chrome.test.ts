import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { canSelectParagraphText, clickParagraphChrome, clickSurfaceChrome, closeChrome, type ReadingChrome } from "../src/reader/chrome.ts";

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

test("clicking a paragraph opens chrome with that selection", () => {
  assert.deepEqual(clickParagraphChrome({ open: false }, selection), { open: true, selection });
});

test("clicking the selected paragraph dismisses its actions", () => {
  assert.deepEqual(clickParagraphChrome({ open: true, selection }, selection), { open: false });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: null }, selection), { open: true, selection });
});

test("clicking the same paragraph with a different highlight state switches selection instead of closing", () => {
  const marked: ParagraphSelection = { ...selection, highlightId: "mark-1" };
  assert.deepEqual(clickParagraphChrome({ open: true, selection }, marked), { open: true, selection: marked });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: marked }, selection), { open: true, selection });
  assert.deepEqual(clickParagraphChrome({ open: true, selection: marked }, marked), { open: false });
});

test("clicking the reading surface opens controls without a paragraph and dismisses open chrome", () => {
  assert.deepEqual(clickSurfaceChrome({ open: false }), { open: true, selection: null });
  assert.deepEqual(clickSurfaceChrome({ open: true, selection }), { open: false });
  assert.deepEqual(clickSurfaceChrome({ open: true, selection: null }), { open: false });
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
  assert.deepEqual(clickSurfaceChrome(closed), { open: true, selection: null });
  assert.deepEqual(clickParagraphChrome(closed, selection), { open: true, selection });
});

test("clicking a different paragraph replaces the selection", () => {
  const other: ParagraphSelection = {
    field: "original",
    paragraph: { parts: [{ text: "Second paragraph" }], quote: "Second paragraph", start: 6, end: 21 },
    highlightId: null,
  };
  const current = clickParagraphChrome({ open: false }, selection);
  assert.deepEqual(clickParagraphChrome(current, other), { open: true, selection: other });
});
