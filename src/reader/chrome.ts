import type { ParagraphSelection } from "./body.tsx";
import type { ResolvedHighlight } from "./data.ts";

export type ParagraphDepth = "paragraph" | "split";

export type ReadingChrome = { dockVisible: boolean } & ({ selection: ParagraphSelection | null; depth: "paragraph" } | { selection: ParagraphSelection; depth: "split" });

export function canSelectParagraphText(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

export function clearParagraph(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null, depth: "paragraph" };
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  const active = current.selection;
  if (active && active.field === selection.field && active.paragraph.start === selection.paragraph.start && active.highlightId === selection.highlightId) return clearParagraph(current);
  return { dockVisible: current.dockVisible, selection, depth: "paragraph" };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  if (current.depth === "split") return clearParagraph(current);
  return { ...current, dockVisible: !current.dockVisible };
}

export function enterSplitChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  const active = current.selection;
  if (current.depth === "split" || !canSelectParagraphText(active) || !canSelectParagraphText(selection)) return current;
  if (active.field !== selection.field || active.paragraph.start !== selection.paragraph.start || active.paragraph.end !== selection.paragraph.end) return current;
  return { dockVisible: current.dockVisible, selection: active, depth: "split" };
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
