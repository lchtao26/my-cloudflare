import type { ParagraphSelection } from "./body.tsx";

export type ParagraphDepth = "paragraph" | "split";

export type ReadingChrome = { open: false } | { open: true; selection: ParagraphSelection | null; depth: "paragraph" } | { open: true; selection: ParagraphSelection; depth: "split" };

export function canSelectParagraphText(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

function sameSelection(current: ReadingChrome, selection: ParagraphSelection) {
  return current.open && current.selection?.field === selection.field && current.selection.paragraph.start === selection.paragraph.start && current.selection.highlightId === selection.highlightId;
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  return sameSelection(current, selection) ? closeChrome() : { open: true, selection, depth: "paragraph" };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  return current.open ? closeChrome() : { open: true, selection: null, depth: "paragraph" };
}

export function enterSplitChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  if (!canSelectParagraphText(selection)) return current;
  if (current.open && current.depth === "split" && sameSelection(current, selection)) return current;
  return { open: true, selection, depth: "split" };
}

export function closeChrome(): ReadingChrome {
  return { open: false };
}
