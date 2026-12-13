import type { ParagraphSelection } from "./body.tsx";
import type { ResolvedHighlight } from "./data.ts";

export type ParagraphDepth = "paragraph" | "split";

export type ReadingChrome = { dockVisible: boolean } & ({ selection: ParagraphSelection | null; depth: "paragraph" } | { selection: ParagraphSelection; depth: "split"; previous: ParagraphSelection | null });

export function canSelectParagraphText(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

export function clearParagraph(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null, depth: "paragraph" };
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  if (!current.dockVisible) return { dockVisible: true, selection: null, depth: "paragraph" };
  const active = current.selection;
  if (active && active.field === selection.field && active.paragraph.start === selection.paragraph.start && active.highlightId === selection.highlightId) return clearParagraph(current);
  return { dockVisible: current.dockVisible, selection, depth: "paragraph" };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  if (current.selection) return dismissParagraph(current);
  return { ...current, dockVisible: !current.dockVisible };
}

export function enterSplitChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  if (current.depth === "split" || !canSelectParagraphText(selection)) return current;
  return { dockVisible: current.dockVisible, selection, depth: "split", previous: current.selection };
}

export function dismissParagraph(current: ReadingChrome): ReadingChrome {
  if (current.depth === "paragraph") return clearParagraph(current);
  return { dockVisible: current.dockVisible, selection: current.previous, depth: "paragraph" };
}

export function savedHighlightChrome(current: ReadingChrome, mark: ResolvedHighlight): ReadingChrome {
  const active = current.selection;
  if (current.depth === "split" || !canSelectParagraphText(active) || active.field !== mark.field || active.paragraph.start !== mark.start || active.paragraph.end !== mark.end) return current;
  return { ...current, selection: { ...active, highlightId: mark.id } };
}

export function deletedHighlightChrome(current: ReadingChrome, id: string): ReadingChrome {
  if (current.depth === "split" || !current.selection || current.selection.highlightId !== id) return current;
  return { ...current, selection: { ...current.selection, highlightId: null } };
}

export function closeChrome(): ReadingChrome {
  return { dockVisible: false, selection: null, depth: "paragraph" };
}
