import assert from "node:assert/strict";
import test from "node:test";
import type { ParagraphSelection } from "../src/reader/body.tsx";
import { clearParagraph, clickSurfaceChrome, closeChrome, holdParagraphChrome, matchingHighlight, type ReadingChrome } from "../src/reader/chrome.ts";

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
    assert.deepEqual(held, { dockVisible: before.dockVisible, selection });
    assert.deepEqual(clearParagraph(held), before);
  }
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
