import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { canSelectParagraphText, type ParagraphDepth } from "./chrome.ts";
import { chooserLeftAction, chooserSubmit, createChooserState, refineLineChoice, resolveParagraphLines, returnToLineChoices, toggleCharChoice, toggleLineChoice, type ChooserState } from "./paragraph-lines.ts";
import { beginPress, installReleaseGuard, type PressHandle } from "./press-hold.ts";
import { tokenizeGraphemes, type TokenRange } from "./tokenize.ts";

type ParagraphAction = (type: "highlight" | "delete" | "explain" | "original", ranges?: TokenRange[]) => void;

function ParagraphChooser({ selected, showOriginalButton, pending, dismiss, act }: { selected: ParagraphSelection; showOriginalButton: boolean; pending: boolean; dismiss: () => void; act: ParagraphAction }) {
  const lines = useMemo(() => resolveParagraphLines(selected.paragraph), [selected.paragraph]);
  const [chooser, setChooser] = useState<ChooserState>(() => createChooserState(lines));
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const linesScrollTopRef = useRef(0);
  const pressRef = useRef<PressHandle | null>(null);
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
    pressRef.current?.cancel();
    pressRef.current = null;
  }

  function armLineHold(lineIndex: number, x: number, y: number) {
    if (chooser.kind !== "lines") return;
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
        linesScrollTopRef.current = previewScrollRef.current?.scrollTop ?? 0;
        setChooser(current => refineLineChoice(current, lines, lineIndex));
      },
    });
  }

  useEffect(() => {
    if (chooser.kind !== "lines") clearPress();
    const scroller = previewScrollRef.current;
    if (!scroller) return;
    scroller.scrollTop = chooser.kind === "chars" ? 0 : linesScrollTopRef.current;
  }, [chooser.kind]);

  useEffect(
    () => () => {
      clearPress();
      releaseGuardRef.current?.();
      releaseGuardRef.current = null;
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
                      linesScrollTopRef.current = previewScrollRef.current?.scrollTop ?? 0;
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

export function ParagraphPanel({ selected, mode, showOriginalButton, pending, enterSplit, dismiss, act }: { selected: ParagraphSelection; mode: ParagraphDepth; showOriginalButton: boolean; pending: boolean; enterSplit: () => void; dismiss: () => void; act: ParagraphAction }) {
  const marking = selected.highlightId !== null;
  if (mode === "split" && !marking && canSelectParagraphText(selected)) {
    return <ParagraphChooser key={`${selected.field}:${selected.paragraph.start}:${selected.paragraph.end}`} selected={selected} showOriginalButton={showOriginalButton} pending={pending} dismiss={dismiss} act={act} />;
  }
  const allowSplit = canSelectParagraphText(selected);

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
            {allowSplit && (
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
