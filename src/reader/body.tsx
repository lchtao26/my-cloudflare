import { Fragment, createElement, useEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent } from "react";
import { canSelectParagraphText, enterSplitChrome, type ParagraphDepth, type ReadingChrome } from "./chrome.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { VOID_MARKDOWN_TAGS } from "./markdown-elements.ts";
import type { ReaderField, ReaderParagraph, ResolvedHighlight } from "./data.ts";
import { beginPress, installReleaseGuard, type PressHandle } from "./press-hold.ts";

export type ParagraphSelection = {
  field: ReaderField;
  paragraph: ReaderParagraph;
  highlightId: string | null;
};

function isSameParagraph(a: ReaderParagraph, b: ReaderParagraph) {
  return a === b || (a.end > a.start && a.start === b.start && a.end === b.end);
}

function targetParagraphIndex(target: EventTarget | null): number | null {
  if (!(target instanceof Element) || target.closest("a,button,img")) return null;
  const value = target.closest("[data-paragraph]")?.getAttribute("data-paragraph");
  return value == null ? null : Number(value);
}

function lines(text: string): ReactNode {
  return text.split("\n").map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));
}

function markedText(text: string, offset: number, highlights: ResolvedHighlight[], anchors: Set<string>) {
  if (!highlights.length) return lines(text);
  const characters = [...text.matchAll(/\S/g)].map(match => match.index);
  const spans = highlights.flatMap(highlight => {
    const start = Math.max(0, highlight.start - offset);
    const end = Math.min(characters.length, highlight.end - offset);
    return start < end
      ? [
          {
            id: highlight.id,
            start: characters[start]!,
            end: characters[end - 1]! + 1,
          },
        ]
      : [];
  });
  if (!spans.length) return lines(text);
  const edges = [...new Set([0, text.length, ...spans.flatMap(span => [span.start, span.end])])].sort((a, b) => a - b);

  return edges.slice(0, -1).map((start, index) => {
    const end = edges[index + 1]!;
    const active = spans.filter(span => span.start <= start && end <= span.end);
    const newAnchors = active.filter(span => !anchors.has(span.id));
    for (const span of newAnchors) anchors.add(span.id);
    const content = active.reduceRight<ReactNode>(
      (child, span) => (
        <mark className="hl" data-hl={span.id}>
          {child}
        </mark>
      ),
      lines(text.slice(start, end)),
    );
    return (
      <Fragment key={start}>
        {newAnchors.map(span => (
          <span key={span.id} id={`hl-${span.id}`} />
        ))}
        {content}
      </Fragment>
    );
  });
}

export function ReadingBody({
  id,
  field,
  lang,
  paragraphs,
  highlights,
  hidden,
  selected,
  select,
  paragraphDepth = "paragraph",
  holdParagraph,
  ignoreMarks = false,
}: {
  id?: string;
  field: ReaderField;
  lang?: string;
  paragraphs: ReaderParagraph[];
  highlights: ResolvedHighlight[];
  hidden?: boolean;
  selected?: ParagraphSelection | null;
  select?: (selection: ParagraphSelection) => void;
  paragraphDepth?: ParagraphDepth;
  holdParagraph?: (selection: ParagraphSelection) => void;
  ignoreMarks?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<PressHandle | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);
  const selectedIndex = !hidden && selected && selected.field === field ? paragraphs.findIndex(paragraph => isSameParagraph(paragraph, selected.paragraph)) : -1;
  const anchors = new Set<string>();
  const marks = highlights.filter(mark => mark.field === field);

  function clearPress() {
    pressRef.current?.cancel();
    pressRef.current = null;
  }

  function holdableSelection(index: number): ParagraphSelection | null {
    const paragraph = paragraphs[index];
    if (!paragraph) return null;
    const selection = { field, paragraph, highlightId: null };
    return canSelectParagraphText(selection) ? selection : null;
  }

  function gestureSelection(target: EventTarget | null): ParagraphSelection | null {
    if (!holdParagraph || !selected) return null;
    const index = targetParagraphIndex(target);
    if (index === null || (!ignoreMarks && target instanceof Element && target.closest("mark[data-hl]"))) return null;
    const selection = holdableSelection(index);
    if (!selection) return null;
    const current: ReadingChrome = { open: true, selection: selected, depth: paragraphDepth };
    return enterSplitChrome(current, selection) === current ? null : selection;
  }

  function arm(selection: ParagraphSelection, x: number, y: number) {
    if (!holdParagraph) return;
    clearPress();
    const scroller: HTMLElement | Window = rootRef.current?.closest<HTMLElement>(".reader-scroll") ?? window;
    pressRef.current = beginPress({
      x,
      y,
      scrollers: [scroller],
      onTouchEnd: () => {
        lastTouchRef.current = performance.now();
      },
      onFire: () => {
        pressRef.current = null;
        window.getSelection()?.removeAllRanges();
        releaseGuardRef.current?.();
        releaseGuardRef.current = installReleaseGuard();
        holdParagraph(selection);
      },
    });
  }

  useEffect(() => clearPress, [selectedIndex, paragraphDepth, hidden]);
  useEffect(
    () => () => {
      clearPress();
      releaseGuardRef.current?.();
      releaseGuardRef.current = null;
    },
    [],
  );

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (!select || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || window.getSelection()?.toString()) return;
    const index = targetParagraphIndex(event.target);
    if (index === null) return;
    const paragraph = paragraphs[index];
    if (!paragraph) return;
    const highlightId = !ignoreMarks && event.target instanceof Element ? (event.target.closest("mark[data-hl]")?.getAttribute("data-hl") ?? null) : null;
    event.stopPropagation();
    select({ field, paragraph, highlightId });
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) {
      clearPress();
      return;
    }
    if (event.button !== 0) return;
    const selection = gestureSelection(event.target);
    if (!selection) return;
    arm(selection, event.clientX, event.clientY);
  }

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (window.PointerEvent) return;
    lastTouchRef.current = performance.now();
    if (event.touches.length !== 1) return clearPress();
    const selection = gestureSelection(event.target);
    if (!selection) return;
    const touch = event.touches[0]!;
    arm(selection, touch.clientX, touch.clientY);
  }

  function onMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (window.PointerEvent || performance.now() - lastTouchRef.current < 1000) return;
    if (event.button !== 0) return clearPress();
    const selection = gestureSelection(event.target);
    if (!selection) return;
    arm(selection, event.clientX, event.clientY);
  }

  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (!holdParagraph || !selected || selected.highlightId !== null) return;
    const index = targetParagraphIndex(event.target);
    if (index === null || index !== selectedIndex || (!ignoreMarks && event.target instanceof Element && event.target.closest("mark[data-hl]"))) return;
    if (holdableSelection(index)) event.preventDefault();
  }

  return (
    <div ref={rootRef} id={id} className="excerpt-body" data-field={field} data-paragraph-actions={select ? "" : undefined} lang={lang} hidden={hidden} onClick={onClick} onPointerDown={onPointerDown} onTouchStart={onTouchStart} onMouseDown={onMouseDown} onContextMenu={onContextMenu}>
      {paragraphs.map((paragraph, index) => {
        let offset = paragraph.start;
        const relevant = marks.filter(mark => mark.start < paragraph.end && mark.end > paragraph.start);
        const isSelected = index === selectedIndex;
        function render(nodes: MarkdownNode[]): ReactNode[] {
          return nodes.map((node, nodeIndex) => {
            if (node.type === "text") {
              const content = markedText(node.text, offset, relevant, anchors);
              offset += node.text.replace(/\s/g, "").length;
              return <Fragment key={nodeIndex}>{content}</Fragment>;
            }
            return createElement(node.tag, { key: nodeIndex, href: node.href, src: node.src, alt: node.alt, start: node.start }, VOID_MARKDOWN_TAGS.has(node.tag) ? undefined : render(node.children));
          });
        }
        return (
          <div key={index} data-paragraph={index} data-selected={isSelected ? "" : undefined}>
            {paragraph.parts.map((part, partIndex) => {
              if ("image" in part) return <img key={partIndex} src={part.image} alt="正文图片" />;
              if (part.markdown) return <Fragment key={partIndex}>{render(part.markdown)}</Fragment>;
              const content = markedText(part.text, offset, relevant, anchors);
              offset += part.text.replace(/\s/g, "").length;
              return <Fragment key={partIndex}>{content}</Fragment>;
            })}
          </div>
        );
      })}
    </div>
  );
}
