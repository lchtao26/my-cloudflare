import type { ParagraphSelection } from "./body.tsx";

export type ParagraphMode = "compact" | "token";

export type ReadingChrome = { open: false } | { open: true; selection: ParagraphSelection; paragraphMode: "token" } | { open: true; selection: ParagraphSelection | null; paragraphMode: "compact" };

export function canChooseTokens(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  const same = current.open && current.selection?.field === selection.field && current.selection.paragraph.start === selection.paragraph.start && current.selection.highlightId === selection.highlightId;
  return same ? closeChrome() : { open: true, selection, paragraphMode: "compact" };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  return current.open ? closeChrome() : { open: true, selection: null, paragraphMode: "compact" };
}

export function enterTokenModeChrome(current: ReadingChrome): ReadingChrome {
  if (!current.open || !canChooseTokens(current.selection)) return current;
  if (current.paragraphMode === "token") return current;
  return { open: true, selection: current.selection, paragraphMode: "token" };
}

export function exitTokenModeChrome(current: ReadingChrome): ReadingChrome {
  if (!current.open || current.paragraphMode !== "token") return current;
  return { open: true, selection: current.selection, paragraphMode: "compact" };
}

export function closeChrome(): ReadingChrome {
  return { open: false };
}
