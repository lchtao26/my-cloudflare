import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { canSelectParagraphText } from "./chrome.ts";
import { chooserLeftAction, chooserSubmit, createChooserState, refineLineChoice, resolveParagraphLines, returnToLineChoices, toggleCharChoice, toggleLineChoice, type ChooserState } from "./paragraph-lines.ts";
import { tokenizeGraphemes, type TokenRange } from "./tokenize.ts";

const HOLD_MS = 500;
const RELEASE_GUARD_MS = 400;
const MOVE_SLOP_PX = 10;
const SCROLL_SLOP_PX = 5;

type ParagraphAction = (type: "highlight" | "delete" | "explain" | "original", ranges?: TokenRange[]) => void;

function ParagraphChooser({ selected, showOriginalButton, pending, dismiss, act }: { selected: ParagraphSelection; showOriginalButton: boolean; pending: boolean; dismiss: () => void; act: ParagraphAction }) {
  const lines = useMemo(() => resolveParagraphLines(selected.paragraph, selected.lines), [selected.paragraph, selected.lines]);
  const [chooser, setChooser] = useState<ChooserState>(() => createChooserState(lines));
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<{ timer: number; stop: () => void } | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);

  const activeLine = chooser.kind === "chars" ? chooser.line : null;
  const charTokens = useMemo(() => (activeLine ? tokenizeGraphemes(activeLine.quote, activeLine.start) : []), [activeLine]);
  const selectableCharCount = useMemo(() => charTokens.reduce((count, token) => count + (token.kind === "token" ? 1 : 0), 0), [charTokens]);
  const submit = chooserSubmit(chooser, selected.paragraph, lines, charTokens);
  const submitDisabled = pending || submit.kind === "disabled";
  const leftAction = chooserLeftAction(chooser);
  const showOriginal = showOriginalButton && leftAction === "close";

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

  function armLineHold(lineIndex: number, x: number, y: number) {
    if (chooser.kind !== "lines") return;
    clearPress();
    const previewScroller = previewScrollRef.current;
    const readerScroller = previewScroller?.closest<HTMLElement>(".reader-scroll") ?? null;
    const startPreviewScroll = previewScroller?.scrollTop ?? 0;
    const startReaderScroll = readerScroller?.scrollTop ?? 0;
    const startWindowScroll = window.scrollY;
    const hasScrolled = () => Math.abs((previewScroller?.scrollTop ?? 0) - startPreviewScroll) > SCROLL_SLOP_PX || Math.abs((readerScroller?.scrollTop ?? 0) - startReaderScroll) > SCROLL_SLOP_PX || Math.abs(window.scrollY - startWindowScroll) > SCROLL_SLOP_PX;
    const checkMove = (nextX: number, nextY: number) => {
      if (Math.abs(nextX - x) > MOVE_SLOP_PX || Math.abs(nextY - y) > MOVE_SLOP_PX || hasScrolled()) clearPress();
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
      if (hasScrolled()) clearPress();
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
    previewScroller?.addEventListener("scroll", onScroll, { passive: true });
    readerScroller?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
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
      previewScroller?.removeEventListener("scroll", onScroll);
      readerScroller?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("blur", onEnd);
    };

    const timer = window.setTimeout(() => {
      clearPress();
      window.getSelection()?.removeAllRanges();
      installReleaseGuard();
      setChooser(current => refineLineChoice(current, lines, lineIndex));
    }, HOLD_MS);

    pressRef.current = { timer, stop };
  }

  useEffect(() => {
    if (chooser.kind !== "lines") clearPress();
  }, [chooser.kind]);

  useEffect(
    () => () => {
      clearPress();
      clearReleaseGuard();
    },
    [],
  );

  function onLinePointerDown(event: ReactPointerEvent<HTMLButtonElement>, lineIndex: number) {
    if (!event.isPrimary) {
      clearPress();
      return;
    }
    if (event.button !== 0) return;
    armLineHold(lineIndex, event.clientX, event.clientY);
  }

  function onLineTouchStart(event: TouchEvent<HTMLButtonElement>, lineIndex: number) {
    if (window.PointerEvent) return;
    lastTouchRef.current = performance.now();
    if (event.touches.length !== 1) return clearPress();
    const touch = event.touches[0]!;
    armLineHold(lineIndex, touch.clientX, touch.clientY);
  }

  function onLineMouseDown(event: MouseEvent<HTMLButtonElement>, lineIndex: number) {
    if (window.PointerEvent || performance.now() - lastTouchRef.current < 1000) return;
    if (event.button !== 0) return clearPress();
    armLineHold(lineIndex, event.clientX, event.clientY);
  }

  function runSubmit(type: "explain" | "highlight") {
    if (pending || submit.kind === "disabled") return;
    if (submit.kind === "paragraph") act(type);
    else act(type, submit.ranges);
  }

  let charIndex = 0;

  return (
    <div id="body-actions" data-mode={chooser.kind}>
      <div id="body-preview-scroll" ref={previewScrollRef}>
        <div id="body-preview" role="group" aria-label={chooser.kind === "lines" ? "选择行" : "选择文字"}>
          {chooser.kind === "lines"
            ? lines.map((line, index) => (
                <div key={index} className="line-row">
                  <button
                    type="button"
                    className="line-item"
                    data-line={index}
                    aria-pressed={chooser.selectedLines.has(index)}
                    onClick={() => setChooser(current => toggleLineChoice(current, index, lines.length))}
                    onPointerDown={event => onLinePointerDown(event, index)}
                    onTouchStart={event => onLineTouchStart(event, index)}
                    onMouseDown={event => onLineMouseDown(event, index)}
                    onContextMenu={event => event.preventDefault()}
                  >
                    {line.quote}
                  </button>
                  <button
                    type="button"
                    className="line-refine keyboard-only"
                    data-line-refine={index}
                    onClick={event => {
                      clearPress();
                      setChooser(current => refineLineChoice(current, lines, index));
                      if (event.detail === 0) {
                        requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-actions button.token, #body-back")?.focus({ preventScroll: true }));
                      }
                    }}
                  >
                    按字选择<span className="visually-hidden">第 {index + 1} 行</span>
                  </button>
                </div>
              ))
            : charTokens.map((token, index) => {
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
              })}
        </div>
      </div>
      <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
        {leftAction === "back" ? (
          <button
            id="body-back"
            type="button"
            onClick={event => {
              const returnIndex = chooser.kind === "chars" ? chooser.lineIndex : 0;
              setChooser(returnToLineChoices);
              if (event.detail === 0) {
                requestAnimationFrame(() => {
                  const target = document.querySelector<HTMLElement>(`#body-actions button.line-item[data-line="${returnIndex}"]`) ?? document.querySelector<HTMLElement>("#body-actions button.line-item");
                  target?.focus({ preventScroll: true });
                });
              }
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
        {showOriginal && (
          <button
            id="body-toggle"
            type="button"
            aria-disabled={pending || undefined}
            onClick={() => {
              if (pending) return;
              act("original");
            }}
          >
            显示原文
          </button>
        )}
        <button id="body-explain" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("explain")}>
          解释
        </button>
        <button id="body-highlight" type="button" aria-disabled={submitDisabled || undefined} onClick={() => runSubmit("highlight")}>
          划线
        </button>
      </div>
    </div>
  );
}

export function ParagraphPanel({ selected, showOriginalButton, pending, dismiss, act }: { selected: ParagraphSelection; showOriginalButton: boolean; pending: boolean; dismiss: () => void; act: ParagraphAction }) {
  const marking = selected.highlightId !== null;
  if (!marking && canSelectParagraphText(selected)) {
    return <ParagraphChooser selected={selected} showOriginalButton={showOriginalButton} pending={pending} dismiss={dismiss} act={act} />;
  }

  return (
    <div id="body-actions" data-mode={marking ? "mark" : "body"}>
      <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
        {marking ? (
          <>
            <button
              id="body-explain"
              type="button"
              aria-disabled={pending || undefined}
              onClick={() => {
                if (pending) return;
                act("explain");
              }}
            >
              解释
            </button>
            <button
              id="body-unhighlight"
              type="button"
              aria-disabled={pending || undefined}
              onClick={() => {
                if (pending) return;
                act("delete");
              }}
            >
              取消划线
            </button>
          </>
        ) : (
          <>
            {showOriginalButton && (
              <button
                id="body-toggle"
                type="button"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return;
                  act("original");
                }}
              >
                显示原文
              </button>
            )}
            <button
              id="body-explain"
              type="button"
              aria-disabled={pending || undefined}
              onClick={() => {
                if (pending) return;
                act("explain");
              }}
            >
              解释
            </button>
            <button
              id="body-highlight"
              type="button"
              aria-disabled={pending || undefined}
              onClick={() => {
                if (pending) return;
                act("highlight");
              }}
            >
              划线
            </button>
          </>
        )}
      </div>
    </div>
  );
}
