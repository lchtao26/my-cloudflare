import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { canSelectParagraphText, paragraphToolsTop, type ParagraphAnchor, type ParagraphDepth } from "./chrome.ts";
import { ReaderDialog } from "./dialog.tsx";
import { chooserLeftAction, chooserReturnFocusIndex, chooserSubmit, createChooserState, refineLineChoice, refineSentenceChoice, resolveLineSentences, resolveParagraphLines, returnToParentChoice, toggleCharChoice, toggleLineChoice, toggleSentenceChoice, type ChooserState } from "./paragraph-lines.ts";
import { beginPress, installReleaseGuard, type PressHandle } from "./press-hold.ts";
import { tokenizeGraphemes, type TokenRange } from "./tokenize.ts";

export type ParagraphAction = (type: "highlight" | "relocate" | "delete" | "explain" | "copy", ranges?: TokenRange[]) => void;
type ChoiceMode = "lines" | "sentences";

const explainIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3.5l1.6 4.9L18.5 10l-4.9 1.6L12 16.5l-1.6-4.9L5.5 10l4.9-1.6L12 3.5zM18.5 16.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z" />
  </svg>
);

function highlightIcon(marking = false) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15.2 4.8l4 4L9.5 18.5H5.5v-4l9.7-9.7z" fill={marking ? "currentColor" : "none"} />
      <path d="M4 21h16" />
    </svg>
  );
}

const copyIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="1.8" />
    <path d="M5 15H4.8A1.8 1.8 0 0 1 3 13.2V4.8A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8V5" />
  </svg>
);

function previewLabel(kind: ChooserState["kind"]) {
  if (kind === "lines") return "选择行";
  if (kind === "sentences") return "选择句子";
  return "选择文字";
}

function ParagraphChooser({ selected, relocating, pending, dismiss, act, toast }: { selected: ParagraphSelection; relocating: boolean; pending: boolean; dismiss: () => void; act: ParagraphAction; toast?: string }) {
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
  const hasSelection = submit.kind === "ranges";
  const leftAction = chooserLeftAction(chooser);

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
    const scrollers: Array<HTMLElement | Window> = [window];
    if (previewScroller) scrollers.push(previewScroller);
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

  useLayoutEffect(() => {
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

  function onChoicePointerDown(event: ReactPointerEvent<HTMLSpanElement>, mode: ChoiceMode, index: number) {
    if (!event.isPrimary) {
      clearPress();
      return;
    }
    if (event.button !== 0) return;
    armHold(mode, index, event.clientX, event.clientY);
  }

  function onChoiceTouchStart(event: TouchEvent<HTMLSpanElement>, mode: ChoiceMode, index: number) {
    if (window.PointerEvent) return;
    lastTouchRef.current = performance.now();
    if (event.touches.length !== 1) return clearPress();
    const touch = event.touches[0]!;
    armHold(mode, index, touch.clientX, touch.clientY);
  }

  function onChoiceMouseDown(event: MouseEvent<HTMLSpanElement>, mode: ChoiceMode, index: number) {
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
      requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-preview .line-item, #body-preview .token, #body-back")?.focus({ preventScroll: true }));
    }
  }

  function runSubmit(type: "explain" | "highlight" | "relocate" | "copy") {
    if (pending || multiRange || submit.kind !== "ranges") return;
    act(type, submit.ranges);
  }

  function choiceRows(items: readonly TokenRange[], selected: ReadonlySet<number>, mode: ChoiceMode, sentenceSource = "") {
    let cursor = 0;
    return items.map((item, index) => {
      const refineLabel = mode === "lines" && (lineSentenceCounts[index] ?? 0) > 1 ? "按句选择" : "按字选择";
      const hidden = mode === "lines" ? `第 ${index + 1} 行` : `第 ${index + 1} 句`;
      const start = sentenceSource.indexOf(item.quote, cursor);
      const separator = start < 0 ? "" : sentenceSource.slice(cursor, start);
      cursor = start < 0 ? cursor : start + item.quote.length;
      return (
        <span key={index} className="line-row">
          {separator}
          <span
            role="button"
            tabIndex={0}
            className="line-item"
            data-line={mode === "lines" ? index : undefined}
            data-sentence={mode === "sentences" ? index : undefined}
            aria-pressed={selected.has(index)}
            onClick={() => {
              if (mode === "lines") setChooser(current => toggleLineChoice(current, index, items.length));
              else setChooser(current => toggleSentenceChoice(current, index));
            }}
            onKeyDown={event => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              if (event.key === "Enter" && !event.repeat) event.currentTarget.click();
            }}
            onKeyUp={event => {
              if (event.key !== " ") return;
              event.preventDefault();
              event.currentTarget.click();
            }}
            onPointerDown={event => onChoicePointerDown(event, mode, index)}
            onTouchStart={event => onChoiceTouchStart(event, mode, index)}
            onMouseDown={event => onChoiceMouseDown(event, mode, index)}
            onContextMenu={event => event.preventDefault()}
          >
            {item.quote}
          </span>
          <button type="button" className="line-refine keyboard-only" data-line-refine={mode === "lines" ? index : undefined} data-sentence-refine={mode === "sentences" ? index : undefined} onClick={event => refineFromKey(event, mode, index)}>
            {refineLabel}
            <span className="visually-hidden">{hidden}</span>
          </button>
        </span>
      );
    });
  }

  let charIndex = 0;

  return (
    <ReaderDialog id="zen-dialog" label="专注摘录" dismiss={dismiss} dismissOutside={false}>
      <div id="body-actions" data-mode={chooser.kind}>
        <div id="body-preview-scroll" ref={previewScrollRef}>
          <div className="zen-page">
            <div className="zen-rule" aria-hidden="true" />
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
                  : choiceRows(chooser.sentences, chooser.selectedSentences, "sentences", chooser.line.quote)}
            </div>
          </div>
        </div>
        <div className="zen-toast" role="status" aria-live="polite" aria-atomic="true">
          {toast && <span>{toast}</span>}
        </div>
        {multiRange && (
          <div className="zen-hint" role="status">
            请选择连续内容
          </div>
        )}
        <div id="zen-tools">
          {hasSelection && (
            <div id="body-actions-buttons" role="toolbar" aria-label="摘录操作">
              {relocating ? (
                <button id="body-highlight" type="button" aria-disabled={pending || multiRange || undefined} onClick={() => runSubmit("relocate")}>
                  {highlightIcon()}
                  更新划线
                </button>
              ) : (
                <>
                  <button id="body-explain" type="button" aria-disabled={pending || undefined} onClick={() => runSubmit("explain")}>
                    {explainIcon}
                    解释
                  </button>
                  <button id="body-highlight" type="button" aria-disabled={pending || undefined} onClick={() => runSubmit("highlight")}>
                    {highlightIcon()}
                    划线
                  </button>
                  <button id="body-copy" type="button" aria-disabled={pending || undefined} onClick={() => runSubmit("copy")}>
                    {copyIcon}
                    复制
                  </button>
                </>
              )}
            </div>
          )}
          {leftAction === "back" ? (
            <button
              id="body-back"
              type="button"
              className="zen-exit"
              aria-label="返回"
              onClick={event => {
                const parent = chooser.kind === "lines" ? null : chooser.parent;
                const returnIndex = chooserReturnFocusIndex(chooser);
                clearPress();
                setChooser(returnToParentChoice);
                if (event.detail !== 0 || parent === null || returnIndex === null) return;
                const attribute = parent.kind === "lines" ? "data-line" : "data-sentence";
                requestAnimationFrame(() => {
                  const target = document.querySelector<HTMLElement>(`#body-preview .line-item[${attribute}="${returnIndex}"]`) ?? document.querySelector<HTMLElement>("#body-preview .line-item");
                  target?.focus({ preventScroll: true });
                });
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m14.5 6-6 6 6 6" />
              </svg>
            </button>
          ) : (
            <button
              id="body-close"
              type="button"
              className="zen-exit"
              aria-label="关闭"
              onClick={event => {
                clearPress();
                const dialog = event.currentTarget.closest("dialog");
                if (dialog) dialog.close();
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12" />
                <path d="M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </ReaderDialog>
  );
}

function placeParagraphTools(tools: HTMLDivElement | null, anchor?: ParagraphAnchor) {
  const body = tools?.parentElement;
  const paragraph = body?.querySelector<HTMLElement>("[data-selected]");
  const scroller = body?.closest<HTMLElement>(".reader-scroll");
  const surface = scroller?.closest<HTMLElement>(".reader-surface");
  if (!tools || !body || !paragraph || !scroller || !surface) return;
  const viewport = window.visualViewport;

  const place = () => {
    const row = paragraph.getBoundingClientRect();
    const reading = scroller.getBoundingClientRect();
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const sync = surface.querySelector(".progress-sync")?.getBoundingClientRect();
    const dock = surface.querySelector(".article-dock-wrap")?.getBoundingClientRect();
    const minLeft = Math.max(reading.left, viewportLeft) + 8;
    const maxRight = Math.min(reading.right, viewportLeft + (viewport?.width ?? window.innerWidth)) - 8;
    const top = paragraphToolsTop(row, { top: Math.max(reading.top, viewportTop, sync?.bottom ?? 0), bottom: Math.min(reading.bottom, viewportTop + (viewport?.height ?? window.innerHeight), dock?.top ?? reading.bottom) }, tools.offsetHeight, anchor);
    const width = tools.offsetWidth;
    if (top === null || width > maxRight - minLeft) {
      tools.style.visibility = "hidden";
      return;
    }
    const center = (row.left + row.right - width) / 2;
    tools.style.top = `${top}px`;
    tools.style.left = `${Math.max(minLeft, Math.min(center, maxRight - width))}px`;
    tools.style.visibility = "visible";
  };

  place();
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  observer?.observe(body);
  observer?.observe(paragraph);
  observer?.observe(scroller);
  observer?.observe(tools);
  const chromeObserver = new MutationObserver(place);
  chromeObserver.observe(surface, { childList: true });
  window.addEventListener("resize", place);
  scroller.addEventListener("scroll", place, { passive: true });
  viewport?.addEventListener("resize", place);
  viewport?.addEventListener("scroll", place);
  return () => {
    observer?.disconnect();
    chromeObserver.disconnect();
    window.removeEventListener("resize", place);
    scroller.removeEventListener("scroll", place);
    viewport?.removeEventListener("resize", place);
    viewport?.removeEventListener("scroll", place);
  };
}

export function ParagraphPanel({ selected, mode, relocating = false, pending, enterSplit, dismiss, act, toast }: { selected: ParagraphSelection; mode: ParagraphDepth; relocating?: boolean; pending: boolean; enterSplit: () => void; dismiss: () => void; act: ParagraphAction; toast?: string }) {
  const toolsRef = useCallback((tools: HTMLDivElement | null) => placeParagraphTools(tools, selected.anchor), [selected]);
  const marking = !relocating && selected.highlightId !== null;
  if (mode === "split" && !marking && canSelectParagraphText(selected)) {
    return <ParagraphChooser key={`${selected.field}:${selected.paragraph.start}:${selected.paragraph.end}`} selected={selected} relocating={relocating} pending={pending} dismiss={dismiss} act={act} toast={toast} />;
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
          requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-preview .line-item, #body-preview .token")?.focus({ preventScroll: true }));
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
    <div id="body-actions" className="paragraph-tools" ref={toolsRef} role="toolbar" aria-label="段落" lang="zh" data-mode={marking ? "mark" : "body"}>
      {split}
      <button id="body-explain" type="button" disabled={pending} onClick={() => act("explain")}>
        {explainIcon}
        解释
      </button>
      <button id={marking ? "body-unhighlight" : "body-highlight"} type="button" aria-pressed={marking} disabled={pending} onClick={() => act(marking ? "delete" : "highlight")}>
        {highlightIcon(marking)}
        {marking ? "取消划线" : "划线"}
      </button>
      <button id="body-copy" type="button" disabled={pending} onClick={() => act("copy")}>
        {copyIcon}
        复制
      </button>
    </div>
  );
}
