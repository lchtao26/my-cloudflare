import type { ParagraphSelection } from "./body.tsx";
import type { ResolvedHighlight } from "./data.ts";
import type { ChooserSubmit } from "./paragraph-lines.ts";

export type ReadingChrome = { dockVisible: boolean; selection: ParagraphSelection | null };

export function clearParagraph(current: ReadingChrome): ReadingChrome {
  return { dockVisible: current.dockVisible, selection: null };
}

export function clickSurfaceChrome(current: ReadingChrome): ReadingChrome {
  return { dockVisible: !current.dockVisible, selection: null };
}

export function holdParagraphChrome(current: ReadingChrome, selection: ParagraphSelection): ReadingChrome {
  if (selection.paragraph.end <= selection.paragraph.start) return current;
  return { dockVisible: current.dockVisible, selection };
}

export function closeChrome(): ReadingChrome {
  return { dockVisible: false, selection: null };
}

export function matchingHighlight(selected: ParagraphSelection, submit: ChooserSubmit, highlights: readonly ResolvedHighlight[]) {
  const target = submit.kind === "paragraph" ? selected.paragraph : submit.ranges.length === 1 ? submit.ranges[0] : null;
  if (!target) return;
  return highlights.find(mark => mark.field === selected.field && mark.start === target.start && mark.end === target.end);
}
