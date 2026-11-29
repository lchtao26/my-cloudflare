import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { canChooseTokens, clickParagraphChrome, clickSurfaceChrome, closeChrome, enterTokenModeChrome, exitTokenModeChrome, type ReadingChrome } from "../src/reader/chrome.ts";

const selection: ParagraphSelection = {
  field: "translation",
  paragraph: { parts: [{ text: "正文段落" }], quote: "正文段落", start: 0, end: 4 },
  highlightId: null,
};

const emptySelection: ParagraphSelection = {
  field: "translation",
  paragraph: { parts: [{ image: "/img/1" }], quote: "", start: 4, end: 4 },
  highlightId: null,
};

test("clicking a paragraph opens compact actions", () => {
  assert.deepEqual(clickParagraphChrome({ open: false }, selection), { open: true, selection, paragraphMode: "compact" });
});

test("clicking the selected paragraph dismisses its actions", () => {
  {
    assert.deepEqual(clickParagraphChrome({ open: true, selection, paragraphMode: "compact" }, selection), { open: false });
    assert.deepEqual(clickParagraphChrome({ open: true, selection: null, paragraphMode: "compact" }, selection), { open: true, selection, paragraphMode: "compact" });
  }
  assert.deepEqual(clickParagraphChrome({ open: true, selection, paragraphMode: "token" }, selection), { open: false });
});

test("clicking the reading surface opens controls without a paragraph", () => {
  assert.deepEqual(clickSurfaceChrome({ open: false }), { open: true, selection: null, paragraphMode: "compact" });
});

test("clicking the reading surface dismisses any open chrome", () => {
  {
    assert.deepEqual(clickSurfaceChrome({ open: true, selection, paragraphMode: "compact" }), { open: false });
    assert.deepEqual(clickSurfaceChrome({ open: true, selection: null, paragraphMode: "compact" }), { open: false });
  }
  assert.deepEqual(clickSurfaceChrome({ open: true, selection, paragraphMode: "token" }), { open: false });
});

test("entering token mode switches a selected plain paragraph into token selection", () => {
  const opened = clickParagraphChrome({ open: false }, selection);
  const tokenChrome = enterTokenModeChrome(opened);
  assert.deepEqual(tokenChrome, { open: true, selection, paragraphMode: "token" });
  assert.equal(enterTokenModeChrome(tokenChrome), tokenChrome);
});

test("entering token mode ignores closed chrome, empty selection, saved marks, and empty paragraphs", () => {
  const closed: ReadingChrome = { open: false };
  const surface = clickSurfaceChrome(closed);
  const marked = clickParagraphChrome(closed, { ...selection, highlightId: "mark" });
  const empty = clickParagraphChrome(closed, emptySelection);
  assert.equal(canChooseTokens(selection), true);
  assert.equal(canChooseTokens(null), false);
  assert.equal(canChooseTokens({ ...selection, highlightId: "mark" }), false);
  assert.equal(canChooseTokens(emptySelection), false);
  assert.equal(enterTokenModeChrome(closed), closed);
  assert.equal(enterTokenModeChrome(surface), surface);
  assert.equal(enterTokenModeChrome(marked), marked);
  assert.equal(enterTokenModeChrome(empty), empty);
});

test("exiting token mode collapses to compact actions and retains the selected paragraph", () => {
  const compact = clickParagraphChrome({ open: false }, selection);
  const tokenChrome = enterTokenModeChrome(compact);
  assert.deepEqual(exitTokenModeChrome(tokenChrome), compact);
  assert.equal(exitTokenModeChrome(compact), compact);
  assert.deepEqual(exitTokenModeChrome({ open: false }), { open: false });
});

test("closing chrome drops its paragraph selection and token mode before opening again", () => {
  const closed = closeChrome();
  assert.deepEqual(closed, { open: false });
  assert.deepEqual(clickSurfaceChrome(closed), { open: true, selection: null, paragraphMode: "compact" });
  assert.deepEqual(clickParagraphChrome(closed, selection), { open: true, selection, paragraphMode: "compact" });
});

test("clicking a different paragraph replaces selection and collapses tokens", () => {
  const other = { ...selection, paragraph: { ...selection.paragraph, start: 4, end: 8 } };
  const current = enterTokenModeChrome(clickParagraphChrome({ open: false }, selection));
  assert.deepEqual(clickParagraphChrome(current, other), { open: true, selection: other, paragraphMode: "compact" });
});
