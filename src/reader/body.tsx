import { Fragment, createElement, useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { VOID_MARKDOWN_TAGS } from "./markdown-elements.ts";
import type { ReaderField, ReaderParagraph, ResolvedHighlight } from "./data.ts";
import { readingRows, type ParagraphSource } from "./reading-mode.ts";
import { usePressHold, type PressEvent } from "./press-hold.ts";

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
  const { startPress, clearPress } = usePressHold();
  const rows = readingRows(body, original);
  const anchors = new Set<string>();

  function gestureSelection(target: EventTarget | null): ParagraphSelection | null {
    if (!holdParagraph) return null;
    const node = targetParagraph(target);
    const row = node ? rows[Number(node.dataset.paragraph)] : null;
    if (!row || row.paragraph.end <= row.paragraph.start) return null;
    return { field: row.field, paragraph: row.paragraph };
  }

  function onPress(event: PressEvent) {
    if (!holdParagraph) return;
    const selection = gestureSelection(event.target);
    if (!selection) return;
    const scroller = rootRef.current?.closest<HTMLElement>(".reader-scroll") ?? window;
    startPress(event, [scroller], () => holdParagraph(selection));
  }

  useEffect(() => clearPress, [clearPress, body.field, original !== undefined, Boolean(holdParagraph)]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || window.getSelection()?.toString()) return;
    const selection = gestureSelection(event.target);
    if (!selection) return;
    event.preventDefault();
    clearPress();
    holdParagraph?.(selection);
  }

  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (gestureSelection(event.target)) event.preventDefault();
  }

  const pressHandlers = selectMode === "paragraph" && holdParagraph ? { onPointerDown: onPress, onTouchStart: onPress, onMouseDown: onPress, onContextMenu } : {};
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
