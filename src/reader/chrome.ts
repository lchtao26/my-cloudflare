import type { ParagraphSelection } from "./body.tsx";

export type ReadingChrome = { open: false } | { open: true; selection: ParagraphSelection | null };

export function canSelectParagraphText(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  const same = current.open && current.selection?.field === selection.field && current.selection.paragraph.start === selection.paragraph.start && current.selection.highlightId === selection.highlightId;
  return same ? closeChrome() : { open: true, selection };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  return current.open ? closeChrome() : { open: true, selection: null };
}

export function closeChrome(): ReadingChrome {
  return { open: false };
}
