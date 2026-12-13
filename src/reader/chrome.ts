import type { ParagraphSelection } from "./body.tsx";
import type { ResolvedHighlight } from "./data.ts";

export type ParagraphDepth = "paragraph" | "split";
export type ParagraphAnchor = { offsetY: number; lineHeight: number };

type VerticalBounds = { top: number; bottom: number };

export type ReadingChrome = { dockVisible: boolean } & ({ selection: ParagraphSelection | null; depth: "paragraph" } | { selection: ParagraphSelection; depth: "split"; previous: ParagraphSelection | null });

export function canSelectParagraphText(selection: ParagraphSelection | null): selection is ParagraphSelection {
  return selection !== null && selection.highlightId === null && selection.paragraph.end > selection.paragraph.start;
}

export function clearParagraph(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null, depth: "paragraph" };
}

export function clickParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  const active = current.selection;
  if (current.dockVisible && active && active.field === selection.field && active.paragraph.start === selection.paragraph.start && active.highlightId === selection.highlightId) return clearParagraph(current);
  return { dockVisible: true, selection, depth: "paragraph" };
}

export function paragraphToolsTop(paragraph: VerticalBounds, reading: VerticalBounds, height: number, anchor?: ParagraphAnchor): number | null {
  const gap = 8;
  const min = reading.top + gap;
  const max = reading.bottom - height - gap;
  if (min > max) return null;
  if (paragraph.bottom <= reading.top) return anchor ? min : null;
  if (paragraph.top >= reading.bottom) return anchor ? max : null;

  const below = paragraph.bottom + gap;
  if (below <= max) return below;
  const above = paragraph.top - height - gap;
  if (above >= min) return above;
  if (!anchor) return max;

  const tap = paragraph.top + anchor.offsetY;
  const belowTap = tap + anchor.lineHeight + gap;
  if (belowTap <= max) return Math.max(belowTap, min);
  const aboveTap = tap - anchor.lineHeight - height - gap;
  if (aboveTap >= min) return Math.min(aboveTap, max);
  return tap - reading.top > reading.bottom - tap ? min : max;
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
