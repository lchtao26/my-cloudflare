import type { ParagraphSelection } from "./body.tsx";
import type { ReaderArticle, ResolvedHighlight } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import type { ChooserSubmit } from "./paragraph-lines.ts";
import { quoteBetween } from "./quote-slice.ts";

export type HighlightToolsAnchor = { element: HTMLElement; y: number };
type HighlightSelection = { kind: "highlight"; id: string; anchor: HighlightToolsAnchor };
export type ReadingChrome = {
  dockVisible: boolean;
  selection: ({ kind: "paragraph" } & ParagraphSelection) | HighlightSelection | null;
};

export function clearSelection(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null };
}

export function escapeChrome(current: ReadingChrome): ReadingChrome {
  return current.selection?.kind === "highlight" ? clearSelection(current) : closeChrome();
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  return { dockVisible: !current.dockVisible, selection: null };
}

export function clickHighlightChrome(current: ReadingChrome, id: string, anchor: HighlightToolsAnchor): ReadingChrome {
  if (current.selection?.kind === "highlight" && current.selection.id === id) return clearSelection(current);
  return { dockVisible: current.dockVisible, selection: { kind: "highlight", id, anchor } };
}

export function holdParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  if (selection.paragraph.end <= selection.paragraph.start) return current;
  return { dockVisible: current.dockVisible, selection: { kind: "paragraph", ...selection } };
}

export function closeChrome(): ReadingChrome {
  return { dockVisible: false, selection: null };
}

export function highlightTarget(data: Pick<ReaderArticle, "actions" | "field" | "body" | "original" | "terms">, id: string) {
  const mark = data.actions?.highlights.find(highlight => highlight.id === id);
  if (!mark || mark.end <= mark.start) return;
  const { field, start, end } = mark;
  const paragraphs = field === data.field ? data.body : field === "original" ? data.original : field === "terms" ? data.terms : [];
  const quote = quoteBetween(paragraphs, start, end);
  if (canonicalText(quote).length !== end - start) return;
  return { id, field, range: { start, end, quote } };
}

export function matchingHighlight(selected: ParagraphSelection, submit: ChooserSubmit, highlights: readonly ResolvedHighlight[]) {
  const target = submit.kind === "paragraph" ? selected.paragraph : submit.ranges.length === 1 ? submit.ranges[0] : null;
  if (!target) return;
  return highlights.find(mark => mark.field === selected.field && mark.start === target.start && mark.end === target.end);
}
