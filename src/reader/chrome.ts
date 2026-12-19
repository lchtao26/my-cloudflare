import type { ParagraphSelection } from "./body.tsx";
import type { ReaderArticle, ReaderField, ResolvedHighlight } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import type { ChooserSubmit } from "./paragraph-lines.ts";
import type { TokenRange } from "./tokenize.ts";
import { quoteBetween } from "./quote-slice.ts";

export type HighlightToolsAnchor = { element: HTMLElement; y: number };
type HighlightSelection = { kind: "highlight"; id: string; anchor: HighlightToolsAnchor };
export type NativeSelection = { kind: "native"; field: ReaderField; range: TokenRange };
export type ReadingChrome = {
  dockVisible: boolean;
  selection: ({ kind: "paragraph" } & ParagraphSelection) | HighlightSelection | NativeSelection | null;
};

export function clearSelection(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null };
}

export function escapeChrome(current: ReadingChrome): ReadingChrome {
  return current.selection?.kind === "highlight" || current.selection?.kind === "native" ? clearSelection(current) : closeChrome();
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

function paragraphAt(node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>(".excerpt-body > [data-paragraph]");
}

function offsetIn(paragraph: HTMLElement, node: Node, offset: number) {
  const prefix = document.createRange();
  prefix.setStart(paragraph, 0);
  prefix.setEnd(node, offset);
  return canonicalText(prefix.toString()).length;
}

export function nativeSelection(main: HTMLElement, data: ReaderArticle): NativeSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  const first = paragraphAt(range.startContainer);
  const last = paragraphAt(range.endContainer);
  if (!first || !last || !main.contains(first) || first.parentElement !== last.parentElement) return null;
  const field = first.dataset.field;
  if (field !== last.dataset.field || (field !== "original" && field !== "translation" && field !== "terms")) return null;
  const paragraphs = fieldParagraphs(data, field);
  const from = paragraphs[Number(first.dataset.sourceIndex)];
  const to = paragraphs[Number(last.dataset.sourceIndex)];
  if (!from || !to) return null;
  const start = from.start + offsetIn(first, range.startContainer, range.startOffset);
  const end = to.start + offsetIn(last, range.endContainer, range.endOffset);
  if (end <= start) return null;
  const quote = selection.toString().trim();
  const text = canonicalText(quote);
  if (text.length !== end - start || text !== canonicalText(quoteBetween(paragraphs, start, end))) return null;
  return { kind: "native", field, range: { start, end, quote } };
}

function fieldParagraphs(data: Pick<ReaderArticle, "field" | "body" | "original" | "terms">, field: string) {
  return field === data.field ? data.body : field === "original" ? data.original : field === "terms" ? data.terms : [];
}

export function highlightTarget(data: Pick<ReaderArticle, "actions" | "field" | "body" | "original" | "terms">, id: string) {
  const mark = data.actions?.highlights.find(highlight => highlight.id === id);
  if (!mark || mark.end <= mark.start) return;
  const { field, start, end } = mark;
  const paragraphs = fieldParagraphs(data, field);
  const quote = quoteBetween(paragraphs, start, end);
  if (canonicalText(quote).length !== end - start) return;
  return { id, field, range: { start, end, quote } };
}

export function matchingHighlight(selected: ParagraphSelection | NativeSelection, submit: ChooserSubmit, highlights: readonly ResolvedHighlight[]) {
  const target = "range" in selected ? selected.range : submit.kind === "paragraph" ? selected.paragraph : submit.ranges.length === 1 ? submit.ranges[0] : null;
  if (!target) return;
  return highlights.find(mark => mark.field === selected.field && mark.start === target.start && mark.end === target.end);
}
