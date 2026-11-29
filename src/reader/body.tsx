import { Fragment, createElement, useEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent } from "react";
import { canChooseTokens, type ParagraphMode } from "./chrome.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { VOID_MARKDOWN_TAGS } from "./markdown-elements.ts";
import type { ReaderField, ReaderParagraph, ResolvedHighlight } from "./data.ts";

const HOLD_MS = 500;
const RELEASE_GUARD_MS = 400;
const MOVE_SLOP_PX = 10;
const SCROLL_SLOP_PX = 5;

export type ParagraphSelection = {
  field: ReaderField;
  paragraph: ReaderParagraph;
  highlightId: string | null;
};

function isSameParagraph(a: ReaderParagraph, b: ReaderParagraph) {
  return a === b || (a.end > a.start && a.start === b.start && a.end === b.end);
}

function targetParagraph(target: EventTarget | null) {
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
  paragraphMode,
  select,
  holdSelected,
}: {
  id?: string;
  field: ReaderField;
  lang?: string;
  paragraphs: ReaderParagraph[];
  highlights: ResolvedHighlight[];
  hidden?: boolean;
  selected?: ParagraphSelection | null;
  paragraphMode?: ParagraphMode;
  select?: (selection: ParagraphSelection) => void;
  holdSelected?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<{ timer: number; stop: () => void } | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);

  const selectedIndex = !hidden && selected && selected.field === field ? paragraphs.findIndex(paragraph => isSameParagraph(paragraph, selected.paragraph)) : -1;
  const selectedHoldable = selectedIndex >= 0 && canChooseTokens(selected ?? null);
  const canArmHold = Boolean(holdSelected) && selectedHoldable && paragraphMode !== "token";
  const selectedKey = selectedIndex >= 0 && selected ? `${selected.field}:${selected.paragraph.start}:${selected.paragraph.end}:${selected.highlightId ?? ""}` : "";

  function clearPress() {
    const press = pressRef.current;
    if (!press) return;
    pressRef.current = null;
    window.clearTimeout(press.timer);
    press.stop();
  }

  function clearReleaseGuard() {
    releaseGuardRef.current?.();
  }

  function installReleaseGuard() {
    clearReleaseGuard();
    let released = false;
    let expireTimer: number | null = null;
    const stop = () => {
      if (expireTimer !== null) window.clearTimeout(expireTimer);
      expireTimer = null;
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
      window.removeEventListener("touchend", onRelease, true);
      window.removeEventListener("touchcancel", onRelease, true);
      window.removeEventListener("mouseup", onRelease, true);
      window.removeEventListener("blur", onRelease, true);
      window.removeEventListener("pointerdown", onNextInteraction, true);
      window.removeEventListener("touchstart", onNextInteraction, true);
      window.removeEventListener("keydown", onNextInteraction, true);
      if (releaseGuardRef.current === stop) releaseGuardRef.current = null;
    };
    const onClickCapture = (event: globalThis.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (released) stop();
    };
    const onRelease = () => {
      if (released) return;
      released = true;
      expireTimer = window.setTimeout(stop, RELEASE_GUARD_MS);
    };
    const onNextInteraction = (event: Event) => {
      if (typeof PointerEvent !== "undefined" && event instanceof PointerEvent && !event.isPrimary) return;
      if (typeof TouchEvent !== "undefined" && event instanceof TouchEvent && event.touches.length !== 1) return;
      stop();
    };
    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    window.addEventListener("touchend", onRelease, true);
    window.addEventListener("touchcancel", onRelease, true);
    window.addEventListener("mouseup", onRelease, true);
    window.addEventListener("blur", onRelease, true);
    window.addEventListener("pointerdown", onNextInteraction, true);
    window.addEventListener("touchstart", onNextInteraction, true);
    window.addEventListener("keydown", onNextInteraction, true);
    releaseGuardRef.current = stop;
  }

  function arm(x: number, y: number) {
    if (!canArmHold || !holdSelected) return;
    clearPress();
    const scroller: HTMLElement | Window = rootRef.current?.closest<HTMLElement>(".reader-scroll") ?? window;
    const scrollOffset = () => (scroller instanceof HTMLElement ? scroller.scrollTop : window.scrollY);
    const startScroll = scrollOffset();
    const checkMove = (nextX: number, nextY: number) => {
      if (Math.abs(nextX - x) > MOVE_SLOP_PX || Math.abs(nextY - y) > MOVE_SLOP_PX || Math.abs(scrollOffset() - startScroll) > SCROLL_SLOP_PX) clearPress();
    };
    const onPointerMove = (event: globalThis.PointerEvent) => {
      if (event.isPrimary) checkMove(event.clientX, event.clientY);
    };
    const onPointerDownDoc = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) clearPress();
    };
    const onTouchMove = (event: globalThis.TouchEvent) => {
      if (event.touches.length !== 1) return clearPress();
      const touch = event.touches[0]!;
      checkMove(touch.clientX, touch.clientY);
    };
    const onTouchStartDoc = (event: globalThis.TouchEvent) => {
      if (event.touches.length !== 1) clearPress();
    };
    const onTouchEndDoc = () => {
      lastTouchRef.current = performance.now();
      clearPress();
    };
    const onMouseMove = (event: globalThis.MouseEvent) => {
      checkMove(event.clientX, event.clientY);
    };
    const onScroll = () => {
      if (Math.abs(scrollOffset() - startScroll) > SCROLL_SLOP_PX) clearPress();
    };
    const onEnd = () => clearPress();

    const usePointer = Boolean(window.PointerEvent);
    if (usePointer) {
      document.addEventListener("pointermove", onPointerMove, true);
      document.addEventListener("pointerup", onEnd, true);
      document.addEventListener("pointercancel", onEnd, true);
      document.addEventListener("pointerdown", onPointerDownDoc, true);
    } else {
      document.addEventListener("touchmove", onTouchMove, true);
      document.addEventListener("touchend", onTouchEndDoc, true);
      document.addEventListener("touchcancel", onEnd, true);
      document.addEventListener("touchstart", onTouchStartDoc, true);
      document.addEventListener("mousemove", onMouseMove, true);
      document.addEventListener("mouseup", onEnd, true);
    }
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("blur", onEnd);

    const stop = () => {
      if (usePointer) {
        document.removeEventListener("pointermove", onPointerMove, true);
        document.removeEventListener("pointerup", onEnd, true);
        document.removeEventListener("pointercancel", onEnd, true);
        document.removeEventListener("pointerdown", onPointerDownDoc, true);
      } else {
        document.removeEventListener("touchmove", onTouchMove, true);
        document.removeEventListener("touchend", onTouchEndDoc, true);
        document.removeEventListener("touchcancel", onEnd, true);
        document.removeEventListener("touchstart", onTouchStartDoc, true);
        document.removeEventListener("mousemove", onMouseMove, true);
        document.removeEventListener("mouseup", onEnd, true);
      }
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("blur", onEnd);
    };

    const timer = window.setTimeout(() => {
      clearPress();
      window.getSelection()?.removeAllRanges();
      installReleaseGuard();
      holdSelected();
    }, HOLD_MS);

    pressRef.current = { timer, stop };
  }

  useEffect(() => clearPress, [selectedKey, canArmHold, hidden]);
  useEffect(
    () => () => {
      clearPress();
      clearReleaseGuard();
    },
    [],
  );

  const anchors = new Set<string>();
  const marks = highlights.filter(mark => mark.field === field);

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (!select || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || window.getSelection()?.toString()) return;
    const paragraph = targetParagraph(event.target);
    if (paragraph === null) return;
    const highlightId = event.target instanceof Element ? (event.target.closest("mark[data-hl]")?.getAttribute("data-hl") ?? null) : null;
    event.stopPropagation();
    select({ field, paragraph: paragraphs[paragraph]!, highlightId });
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) {
      clearPress();
      return;
    }
    if (event.button !== 0 || !canArmHold) return;
    if (targetParagraph(event.target) !== selectedIndex) return;
    arm(event.clientX, event.clientY);
  }

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (window.PointerEvent) return;
    lastTouchRef.current = performance.now();
    if (event.touches.length !== 1) return clearPress();
    if (!canArmHold || targetParagraph(event.target) !== selectedIndex) return;
    const touch = event.touches[0]!;
    arm(touch.clientX, touch.clientY);
  }

  function onMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (window.PointerEvent || performance.now() - lastTouchRef.current < 1000) return;
    if (event.button !== 0) return clearPress();
    if (!canArmHold || targetParagraph(event.target) !== selectedIndex) return;
    arm(event.clientX, event.clientY);
  }

  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (selectedHoldable && targetParagraph(event.target) === selectedIndex) event.preventDefault();
  }

  return (
    <div ref={rootRef} id={id} className="excerpt-body" data-field={field} data-paragraph-actions={select ? "" : undefined} lang={lang} hidden={hidden} onClick={onClick} onPointerDown={onPointerDown} onTouchStart={onTouchStart} onMouseDown={onMouseDown} onContextMenu={onContextMenu}>
      {paragraphs.map((paragraph, index) => {
        let offset = paragraph.start;
        const relevant = marks.filter(mark => mark.start < paragraph.end && mark.end > paragraph.start);
        const isSelected = index === selectedIndex;
        function render(nodes: MarkdownNode[]): ReactNode[] {
          return nodes.map((node, index) => {
            if (node.type === "text") {
              const content = markedText(node.text, offset, relevant, anchors);
              offset += node.text.replace(/\s/g, "").length;
              return <Fragment key={index}>{content}</Fragment>;
            }
            return createElement(node.tag, { key: index, href: node.href, src: node.src, alt: node.alt, start: node.start }, VOID_MARKDOWN_TAGS.has(node.tag) ? undefined : render(node.children));
          });
        }
        return (
          <div key={index} data-paragraph={index} data-selected={isSelected ? "" : undefined} data-hold-select={isSelected && selectedHoldable ? "" : undefined}>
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
