import { Fragment, createElement, useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent } from "react";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { VOID_MARKDOWN_TAGS } from "./markdown-elements.ts";
import type { ReaderField, ReaderParagraph, ResolvedHighlight } from "./data.ts";
import { readingRows, type ParagraphSource } from "./reading-mode.ts";
import { beginPress, installReleaseGuard, type PressHandle } from "./press-hold.ts";

export type ParagraphSelection = {
  field: ReaderField;
  paragraph: ReaderParagraph;
};

function targetParagraph(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest("a,button,img")) return null;
  return target.closest<HTMLElement>("[data-paragraph]");
}

function lines(text: string): ReactNode {
  return text.split("\n").map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));
}

function markedText(text: string, offset: number, highlights: ResolvedHighlight[], anchors: Set<string>, arrival?: string) {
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
        <mark className="hl" data-hl={span.id} data-arrival={span.id === arrival && newAnchors.includes(span) ? "" : undefined}>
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

export function ReadingBody({ id, body, original, highlights, arrival, holdParagraph, selectMode }: { id?: string; selectMode: "paragraph" | "native"; body: ParagraphSource; original?: ParagraphSource; highlights: ResolvedHighlight[]; arrival?: string; holdParagraph?: (selection: ParagraphSelection) => void }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<PressHandle | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);
  const rows = readingRows(body, original);
  const anchors = new Set<string>();

  function clearPress() {
    pressRef.current?.cancel();
    pressRef.current = null;
  }

  function gestureSelection(target: EventTarget | null): ParagraphSelection | null {
    if (!holdParagraph) return null;
    const node = targetParagraph(target);
    const row = node ? rows[Number(node.dataset.paragraph)] : null;
    if (!row || row.paragraph.end <= row.paragraph.start) return null;
    return { field: row.field, paragraph: row.paragraph };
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

  useEffect(() => clearPress, [body.field, original !== undefined, Boolean(holdParagraph)]);
  useEffect(
    () => () => {
      clearPress();
      releaseGuardRef.current?.();
      releaseGuardRef.current = null;
    },
    [],
  );

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || window.getSelection()?.toString()) return;
    const selection = gestureSelection(event.target);
    if (!selection) return;
    event.preventDefault();
    clearPress();
    holdParagraph?.(selection);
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
    if (gestureSelection(event.target)) event.preventDefault();
  }

  const pressHandlers = selectMode === "paragraph" && holdParagraph ? { onPointerDown, onTouchStart, onMouseDown, onContextMenu } : {};
  return (
    <div ref={rootRef} id={id} className="excerpt-body" data-field={original ? "bilingual" : body.field} data-hold={holdParagraph ? selectMode : undefined} lang={body.lang} onKeyDown={onKeyDown} {...pressHandlers}>
      {rows.map(({ field, lang, paragraph, parts, index }, position) => {
        let offset = paragraph.start;
        const relevant = highlights.filter(mark => mark.field === field && mark.start < paragraph.end && mark.end > paragraph.start);
        function render(nodes: MarkdownNode[]): ReactNode[] {
          return nodes.map((node, nodeIndex) => {
            if (node.type === "text") {
              const content = markedText(node.text, offset, relevant, anchors, arrival);
              offset += node.text.replace(/\s/g, "").length;
              return <Fragment key={nodeIndex}>{content}</Fragment>;
            }
            return createElement(node.tag, { key: nodeIndex, href: node.href, src: node.src, alt: node.alt, start: node.start }, VOID_MARKDOWN_TAGS.has(node.tag) ? undefined : render(node.children));
          });
        }
        return (
          <div key={`${field}:${index}`} lang={lang} data-field={field} data-paragraph={position} data-source-index={index} tabIndex={holdParagraph && paragraph.end > paragraph.start ? 0 : undefined}>
            {parts.map((part, partIndex) => {
              if ("image" in part) return <img key={partIndex} src={part.image} alt="正文图片" />;
              if (part.markdown) return <Fragment key={partIndex}>{render(part.markdown)}</Fragment>;
              const content = markedText(part.text, offset, relevant, anchors, arrival);
              offset += part.text.replace(/\s/g, "").length;
              return <Fragment key={partIndex}>{content}</Fragment>;
            })}
          </div>
        );
      })}
    </div>
  );
}
