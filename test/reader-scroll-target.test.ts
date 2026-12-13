import assert from "node:assert/strict";
import test from "node:test";
import { EINK_STYLE } from "../src/reader/style.ts";
import { columnPageDelta, gutterSide, progressRatio, readingUsesColumn, windowPageDelta, type ScrollRange } from "../src/reader/scroll-target.ts";

// Measured on HeadlessChrome/76.0.3803.0 with the article column CSS and no :has() support.
const legacyColumn: ScrollRange = { scrollHeight: 9837, clientHeight: 9837 };
const legacyDocument: ScrollRange = { scrollHeight: 9957, clientHeight: 1212 };

function page(direction: -1 | 1, readerColumn: boolean, column: ScrollRange & { scrollTop: number }, documentRange: ScrollRange & { scrollTop: number }, visibleHeight: number, lineHeight: number) {
  const nested = readingUsesColumn(readerColumn, column, documentRange);
  const nextColumn = { ...column };
  const nextDocument = { ...documentRange };
  if (nested) {
    const max = Math.max(0, nextColumn.scrollHeight - nextColumn.clientHeight);
    nextColumn.scrollTop = Math.min(max, Math.max(0, nextColumn.scrollTop + columnPageDelta(direction, nextColumn.clientHeight)));
  } else {
    const max = Math.max(0, nextDocument.scrollHeight - nextDocument.clientHeight);
    nextDocument.scrollTop = Math.min(max, Math.max(0, nextDocument.scrollTop + windowPageDelta(direction, visibleHeight, lineHeight, nextDocument.scrollTop)));
  }
  const box = nested ? nextColumn : nextDocument;
  return { target: nested ? "column" : "document", progress: progressRatio(box.scrollTop, box), column: nextColumn, document: nextDocument };
}

test("legacy detail gutters page the document and update progress", () => {
  assert.equal(readingUsesColumn(true, legacyColumn, legacyDocument), false);
  assert.equal(gutterSide(158, 182, 798), -1);
  assert.equal(gutterSide(822, 182, 798), 1);
  assert.equal(gutterSide(400, 182, 798), 0);
  const start = { column: { ...legacyColumn, scrollTop: 0 }, document: { ...legacyDocument, scrollTop: 0 } };
  const right = page(1, true, start.column, start.document, 1132, 32);
  assert.equal(right.target, "document");
  assert.equal(right.column.scrollTop, 0);
  assert.equal(right.document.scrollTop, 1100);
  assert.ok(right.progress > 0.12 && right.progress < 0.13);
  const left = page(-1, true, right.column, right.document, 1132, 32);
  assert.equal(left.document.scrollTop, 0);
  assert.equal(left.progress, 0);
});

test("nested detail gutters page the column and leave the document", () => {
  const column = { scrollHeight: 4000, clientHeight: 800, scrollTop: 100 };
  const documentRange = { scrollHeight: 800, clientHeight: 800, scrollTop: 0 };
  const right = page(1, true, column, documentRange, 800, 32);
  assert.equal(right.target, "column");
  assert.equal(right.column.scrollTop, 900);
  assert.equal(right.document.scrollTop, 0);
  assert.equal(right.progress, 900 / 3200);
  const left = page(-1, true, right.column, right.document, 800, 32);
  assert.equal(left.column.scrollTop, 100);
  assert.equal(left.document.scrollTop, 0);
});

test("a short nested article stays on the column", () => {
  const column = { scrollHeight: 400, clientHeight: 800 };
  const documentRange = { scrollHeight: 800, clientHeight: 800 };
  assert.equal(readingUsesColumn(true, column, documentRange), true);
  assert.equal(progressRatio(0, column), 1);
});

test("the list pages the document even when its column is tall", () => {
  const column = { scrollHeight: 5000, clientHeight: 900, scrollTop: 0 };
  const documentRange = { scrollHeight: 5000, clientHeight: 800, scrollTop: 0 };
  const right = page(1, false, column, documentRange, 700, 28);
  assert.equal(right.target, "document");
  assert.equal(right.column.scrollTop, 0);
  assert.equal(right.document.scrollTop, 672);
});

test("paging back to the top clears a rounded pixel for pull to refresh", () => {
  const column = { scrollHeight: 5000, clientHeight: 900, scrollTop: 0 };
  const documentRange = { scrollHeight: 5000, clientHeight: 800, scrollTop: 673 };
  assert.equal(page(-1, false, column, documentRange, 700, 28).document.scrollTop, 0);
  assert.equal(page(-1, false, column, { ...documentRange, scrollTop: 674 }, 700, 28).document.scrollTop, 2);
});

test("article scroll lock is a class rule Chrome 73 can parse", () => {
  assert.match(EINK_STYLE, /html\.reader-article,body\.reader-article\{height:100%;overflow:hidden;\}/);
  assert.match(EINK_STYLE, /body\.reader-article\{padding:0;\}/);
  assert.match(EINK_STYLE, /\.reader-surface\.reader-article\{display:flex;flex-direction:column;height:100vh;height:100dvh;min-height:0;padding:0;overflow:hidden;\}/);
  assert.match(EINK_STYLE, /@media \(min-width:440px\)\{\.reader-surface\.reader-article\{padding-right:0;padding-left:0;\}\}/);
  const classRule = EINK_STYLE.split("}").find(rule => rule.includes("html.reader-article,body.reader-article{"));
  assert.ok(classRule);
  assert.equal(classRule.includes(":has("), false);
});

test("the progress header takes space above the article and uses the same responsive column", () => {
  assert.match(EINK_STYLE, /\.reading-progress\{[^}]*flex:none;/);
  assert.doesNotMatch(EINK_STYLE, /\.progress-sync\{[^}]*position:(fixed|absolute)/);
  const columnRules = [...EINK_STYLE.matchAll(/\.reader-scroll,\.reading-progress,[^{]+\{[^}]*max-width:[^}]+\}/g)];
  assert.equal(columnRules.length, 3);
});
