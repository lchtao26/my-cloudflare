import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { canSelectParagraphText, type ParagraphDepth } from "./chrome.ts";
import {
  chooserCanShowOriginal,
  chooserLeftAction,
  chooserOriginalScope,
  chooserReturnFocusIndex,
  chooserSubmit,
  createChooserState,
  refineLineChoice,
  refineSentenceChoice,
  resolveLineSentences,
  resolveParagraphLines,
  returnToParentChoice,
  toggleCharChoice,
  toggleLineChoice,
  toggleSentenceChoice,
  type ChooserState,
  type OriginalMatchScope,
} from "./paragraph-lines.ts";
import { beginPress, installReleaseGuard, type PressHandle } from "./press-hold.ts";
import { tokenizeGraphemes, type TokenRange } from "./tokenize.ts";

type ParagraphAction = (type: "highlight" | "relocate" | "delete" | "explain" | "original", ranges?: TokenRange[], scope?: OriginalMatchScope) => void;
type ChoiceMode = "lines" | "sentences";

function previewLabel(kind: ChooserState["kind"]) {
  if (kind === "lines") return "选择行";
  if (kind === "sentences") return "选择句子";
  return "选择文字";
}

function ParagraphChooser({ selected, showOriginalButton, relocating, pending, dismiss, act }: { selected: ParagraphSelection; showOriginalButton: boolean; relocating: boolean; pending: boolean; dismiss: () => void; act: ParagraphAction }) {
  const lines = useMemo(() => resolveParagraphLines(selected.paragraph), [selected.paragraph]);
  const lineSentenceCounts = useMemo(() => lines.map(line => resolveLineSentences(line).length), [lines]);
  const [chooser, setChooser] = useState<ChooserState>(() => createChooserState(lines));
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const linesScrollTopRef = useRef(0);
  const sentencesScrollTopRef = useRef(0);
  const pressRef = useRef<PressHandle | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);

  const activeTarget = chooser.kind === "chars" ? chooser.target : null;
  const charTokens = useMemo(() => (activeTarget ? tokenizeGraphemes(activeTarget.quote, activeTarget.start) : []), [activeTarget]);
  const selectableCharCount = useMemo(() => charTokens.reduce((count, token) => count + (token.kind === "token" ? 1 : 0), 0), [charTokens]);
  const submit = chooserSubmit(chooser, selected.paragraph, lines, charTokens);
  const multiRange = relocating && submit.kind === "ranges" && submit.ranges.length > 1;
  const submitDisabled = pending || submit.kind === "disabled" || multiRange;
  const leftAction = chooserLeftAction(chooser);
  const showOriginal = !relocating && showOriginalButton && (chooserCanShowOriginal(chooser) || submit.kind === "paragraph");

  function clearPress() {
    pressRef.current?.cancel();
    pressRef.current = null;
  }

  function rememberLayerScroll(mode: ChoiceMode) {
    const scrollTop = previewScrollRef.current?.scrollTop ?? 0;
    if (mode === "lines") {
      linesScrollTopRef.current = scrollTop;
      sentencesScrollTopRef.current = 0;
      return;
    }
    sentencesScrollTopRef.current = scrollTop;
  }

  function armHold(mode: ChoiceMode, index: number, x: number, y: number) {
    if (chooser.kind !== mode) return;
    clearPress();
    const previewScroller = previewScrollRef.current;
    const readerScroller = previewScroller?.closest<HTMLElement>(".reader-scroll") ?? null;
    const scrollers: Array<HTMLElement | Window> = [window];
    if (previewScroller) scrollers.push(previewScroller);
    if (readerScroller && readerScroller !== previewScroller) scrollers.push(readerScroller);
    pressRef.current = beginPress({
      x,
      y,
      scrollers,
      onTouchEnd: () => {
        lastTouchRef.current = performance.now();
      },
      onFire: () => {
        pressRef.current = null;
        window.getSelection()?.removeAllRanges();
        releaseGuardRef.current?.();
        releaseGuardRef.current = installReleaseGuard();
        rememberLayerScroll(mode);
        if (mode === "lines") setChooser(current => refineLineChoice(current, lines, index));
        else setChooser(current => refineSentenceChoice(current, index));
      },
    });
  }

  useEffect(() => {
    if (chooser.kind === "chars") clearPress();
    const scroller = previewScrollRef.current;
    if (!scroller) return;
    if (chooser.kind === "lines") scroller.scrollTop = linesScrollTopRef.current;
    else if (chooser.kind === "sentences") scroller.scrollTop = sentencesScrollTopRef.current;
    else scroller.scrollTop = 0;
  }, [chooser.kind]);

  useEffect(
    () => () => {
      clearPress();
      releaseGuardRef.current?.();
      releaseGuardRef.current = null;
    },
    [],
  );

  function onChoicePointerDown(event: ReactPointerEvent<HTMLButtonElement>, mode: ChoiceMode, index: number) {
    if (!event.isPrimary) {
      clearPress();
      return;
    }
    if (event.button !== 0) return;
    armHold(mode, index, event.clientX, event.clientY);
  }

  function onChoiceTouchStart(event: TouchEvent<HTMLButtonElement>, mode: ChoiceMode, index: number) {
    if (window.PointerEvent) return;
    lastTouchRef.current = performance.now();
    if (event.touches.length !== 1) return clearPress();
    const touch = event.touches[0]!;
    armHold(mode, index, touch.clientX, touch.clientY);
  }

  function onChoiceMouseDown(event: MouseEvent<HTMLButtonElement>, mode: ChoiceMode, index: number) {
    if (window.PointerEvent || performance.now() - lastTouchRef.current < 1000) return;
    if (event.button !== 0) return clearPress();
    armHold(mode, index, event.clientX, event.clientY);
  }

  function refineFromKey(event: MouseEvent<HTMLButtonElement>, mode: ChoiceMode, index: number) {
    clearPress();
    rememberLayerScroll(mode);
    if (mode === "lines") setChooser(current => refineLineChoice(current, lines, index));
    else setChooser(current => refineSentenceChoice(current, index));
    if (event.detail === 0) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-actions button.line-item, #body-actions button.token, #body-back")?.focus({ preventScroll: true }));
    }
  }

  function runSubmit(type: "explain" | "highlight" | "relocate" | "original") {
    if (pending || multiRange || submit.kind === "disabled") return;
    if (submit.kind === "paragraph") act(type);
    else if (type === "original") act("original", submit.ranges, chooserOriginalScope(chooser, submit) ?? undefined);
    else act(type, submit.ranges);
  }

  function choiceRows(items: readonly TokenRange[], selected: ReadonlySet<number>, mode: ChoiceMode) {
    return items.map((item, index) => {
      const refineLabel = mode === "lines" && (lineSentenceCounts[index] ?? 0) > 1 ? "按句选择" : "按字选择";
      const hidden = mode === "lines" ? `第 ${index + 1} 行` : `第 ${index + 1} 句`;
      return (
        <div key={index} className="line-row">
          <button
            type="button"
            className="line-item"
            data-line={mode === "lines" ? index : undefined}
            data-sentence={mode === "sentences" ? index : undefined}
            aria-pressed={selected.has(index)}
            onClick={() => {
              if (mode === "lines") setChooser(current => toggleLineChoice(current, index, items.length));
              else setChooser(current => toggleSentenceChoice(current, index));
            }}
            onPointerDown={event => onChoicePointerDown(event, mode, index)}
            onTouchStart={event => onChoiceTouchStart(event, mode, index)}
            onMouseDown={event => onChoiceMouseDown(event, mode, index)}
            onContextMenu={event => event.preventDefault()}
          >
            {item.quote}
          </button>
          <button type="button" className="line-refine keyboard-only" data-line-refine={mode === "lines" ? index : undefined} data-sentence-refine={mode === "sentences" ? index : undefined} onClick={event => refineFromKey(event, mode, index)}>
            {refineLabel}
            <span className="visually-hidden">{hidden}</span>
          </button>
        </div>
      );
    });
  }

  let charIndex = 0;

  return (
    <div id="body-actions" data-mode={chooser.kind}>
      <div id="body-preview-scroll" ref={previewScrollRef}>
        <div id="body-preview" role="group" aria-label={previewLabel(chooser.kind)}>
          {chooser.kind === "chars"
            ? charTokens.map((token, index) => {
                if (token.kind === "space") {
                  if (token.text.includes("\n")) return <span key={index} className="token-break" />;
                  return <span key={index} className="token-space" aria-hidden="true" />;
                }
                if (token.kind === "mark") {
                  return (
                    <span key={index} className="token-mark">
                      {token.text}
                    </span>
                  );
                }
                const ordinal = charIndex++;
                return (
                  <button key={index} type="button" className="token" aria-pressed={chooser.selectedChars.has(ordinal)} onClick={() => setChooser(current => toggleCharChoice(current, ordinal, selectableCharCount))}>
                    {token.text}
                  </button>
                );
              })
            : chooser.kind === "lines"
              ? choiceRows(lines, chooser.selectedLines, "lines")
              : choiceRows(chooser.sentences, chooser.selectedSentences, "sentences")}
        </div>
      </div>
      <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
        {leftAction === "back" ? (
          <button
            id="body-back"
            type="button"
            onClick={event => {
              const parent = chooser.kind === "lines" ? null : chooser.parent;
              const returnIndex = chooserReturnFocusIndex(chooser);
              clearPress();
              setChooser(returnToParentChoice);
              if (event.detail !== 0 || parent === null || returnIndex === null) return;
              const attribute = parent.kind === "lines" ? "data-line" : "data-sentence";
              requestAnimationFrame(() => {
                const target = document.querySelector<HTMLElement>(`#body-actions button.line-item[${attribute}="${returnIndex}"]`) ?? document.querySelector<HTMLElement>("#body-actions button.line-item");
                target?.focus({ preventScroll: true });
              });
            }}
          >
            返回
          </button>
        ) : (
          <button
            id="body-close"
            type="button"
            onClick={() => {
              clearPress();
              dismiss();
            }}
          >
            关闭
          </button>
        )}
        {relocating ? (
          <>
            {multiRange && (
              <span className="relocate-hint" role="status">
                请选择连续内容
              </span>
            )}
            <button id="body-highlight" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("relocate")}>
              更新划线
            </button>
          </>
        ) : (
          <>
            {showOriginal && (
              <button id="body-toggle" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("original")}>
                显示原文
              </button>
            )}
            <button id="body-explain" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("explain")}>
              解释
            </button>
            <button id="body-highlight" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("highlight")}>
              划线
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function placeParagraphTools(tools: HTMLDivElement | null) {
  if (!tools || !tools.parentElement) return;
  const paragraph = tools.parentElement;
  const scroller = paragraph.closest<HTMLElement>(".reader-scroll");
  if (!scroller) return;

  const place = () => {
    const text = document.createRange();
    text.setStart(paragraph, 0);
    text.setEndBefore(tools);
    const lines = text.getClientRects();
    const last = lines[lines.length - 1];
    const room = last ? paragraph.getBoundingClientRect().right - last.right : 0;
    paragraph.classList.toggle("tools-below", room < tools.offsetWidth + 10);
    const overflow = tools.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    if (overflow > 0) scroller.scrollTop += overflow + 8;
  };

  place();
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  if (observer) {
    observer.observe(paragraph);
    observer.observe(scroller);
  } else window.addEventListener("resize", place);
  return () => {
    if (observer) observer.disconnect();
    else window.removeEventListener("resize", place);
    paragraph.classList.remove("tools-below");
  };
}

export function ParagraphPanel({ selected, mode, showOriginalButton, relocating = false, pending, enterSplit, dismiss, act }: { selected: ParagraphSelection; mode: ParagraphDepth; showOriginalButton: boolean; relocating?: boolean; pending: boolean; enterSplit: () => void; dismiss: () => void; act: ParagraphAction }) {
  const marking = !relocating && selected.highlightId !== null;
  if (mode === "split" && !marking && canSelectParagraphText(selected)) {
    return <ParagraphChooser key={`${selected.field}:${selected.paragraph.start}:${selected.paragraph.end}`} selected={selected} showOriginalButton={showOriginalButton} relocating={relocating} pending={pending} dismiss={dismiss} act={act} />;
  }
  const allowSplit = canSelectParagraphText(selected);

  const split = allowSplit && (
    <button
      id="body-split"
      className="keyboard-only"
      type="button"
      onClick={event => {
        enterSplit();
        if (event.detail === 0) {
          requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-actions button.line-item, #body-actions button.token")?.focus({ preventScroll: true }));
        }
      }}
    >
      拆分
    </button>
  );

  if (relocating) {
    return (
      <div id="body-actions" data-mode="body">
        <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
          <button id="body-close" type="button" onClick={dismiss}>
            关闭
          </button>
          {split}
          <button
            id="body-highlight"
            type="button"
            aria-disabled={pending || !allowSplit || undefined}
            onClick={() => {
              if (pending || !allowSplit) return;
              act("relocate");
            }}
          >
            更新划线
          </button>
        </div>
      </div>
    );
  }

  return (
    <div id="body-actions" className="paragraph-tools" ref={placeParagraphTools} role="toolbar" aria-label="段落" lang="zh" data-mode={marking ? "mark" : "body"}>
      {split}
      <button id="body-explain" type="button" disabled={pending} onClick={() => act("explain")}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5.5 5.5h13A1.5 1.5 0 0 1 20 7v8a1.5 1.5 0 0 1-1.5 1.5h-8l-4 3.2v-3.2h-1A1.5 1.5 0 0 1 4 15V7a1.5 1.5 0 0 1 1.5-1.5zM8 9.5h8M8 13h5.5" />
        </svg>
        解释
      </button>
      <span aria-hidden="true" />
      <button id={marking ? "body-unhighlight" : "body-highlight"} type="button" aria-pressed={marking} disabled={pending} onClick={() => act(marking ? "delete" : "highlight")}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15.2 4.8l4 4L10 18H6v-4l9.2-9.2z" fill={marking ? "currentColor" : "none"} />
          <path d="M13 7l4 4M4.5 20.5h15" />
        </svg>
        {marking ? "取消划线" : "划线"}
      </button>
    </div>
  );
}
