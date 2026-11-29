import { Fragment, createElement, type MouseEvent, type ReactNode } from "react";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { VOID_MARKDOWN_TAGS } from "./markdown-elements.ts";
import { measureParagraphLines, type ParagraphLine } from "./paragraph-lines.ts";
import type { ReaderField, ReaderParagraph, ResolvedHighlight } from "./data.ts";

export type ParagraphSelection = {
  field: ReaderField;
  paragraph: ReaderParagraph;
  highlightId: string | null;
  lines: ParagraphLine[];
};

function isSameParagraph(a: ReaderParagraph, b: ReaderParagraph) {
  return a === b || (a.end > a.start && a.start === b.start && a.end === b.end);
}

function targetParagraphElement(target: EventTarget | null): { index: number; element: Element } | null {
  if (!(target instanceof Element) || target.closest("a,button,img")) return null;
  const element = target.closest("[data-paragraph]");
  const value = element?.getAttribute("data-paragraph");
  return element && value != null ? { index: Number(value), element } : null;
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
}: {
  id?: string;
  field: ReaderField;
  lang?: string;
  paragraphs: ReaderParagraph[];
  highlights: ResolvedHighlight[];
  hidden?: boolean;
  selected?: ParagraphSelection | null;
  select?: (selection: ParagraphSelection) => void;
}) {
  const selectedIndex = !hidden && selected && selected.field === field ? paragraphs.findIndex(paragraph => isSameParagraph(paragraph, selected.paragraph)) : -1;
  const anchors = new Set<string>();
  const marks = highlights.filter(mark => mark.field === field);

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (!select || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || window.getSelection()?.toString()) return;
    const target = targetParagraphElement(event.target);
    if (!target) return;
    const paragraph = paragraphs[target.index];
    if (!paragraph) return;
    const highlightId = event.target instanceof Element ? (event.target.closest("mark[data-hl]")?.getAttribute("data-hl") ?? null) : null;
    const dismissing = target.index === selectedIndex && selected?.highlightId === highlightId;
    const measuredLines = dismissing || highlightId !== null || paragraph.end <= paragraph.start ? [] : measureParagraphLines(target.element, paragraph);
    event.stopPropagation();
    select({ field, paragraph, highlightId, lines: measuredLines });
  }

  return (
    <div id={id} className="excerpt-body" data-field={field} data-paragraph-actions={select ? "" : undefined} lang={lang} hidden={hidden} onClick={onClick}>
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
