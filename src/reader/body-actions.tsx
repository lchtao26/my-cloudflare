import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { matchingHighlight, type HighlightToolsAnchor, type NativeSelection } from "./chrome.ts";
import type { ResolvedHighlight } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { ReaderIcon } from "./icons.tsx";
import { chooserSubmit, createChooserState, refineLineChoice, refineSentenceChoice, resolveLineSentences, resolveParagraphLines, returnToParentChoice, selectCharRange, toggleCharChoice, toggleLineChoice, toggleSentenceChoice, type ChooserState, type ChooserSubmit } from "./paragraph-lines.ts";
import { beginPress, installReleaseGuard, MOVE_SLOP_PX, type PressHandle } from "./press-hold.ts";
import { tokenizeGraphemes, type TokenRange } from "./tokenize.ts";

type TextAction = "highlight" | "explain" | "study" | "copy";
type SubmitAction = TextAction | "relocate";
export type ParagraphAction = { type: SubmitAction; submit: ChooserSubmit } | { type: "delete"; id: string };
type ChoiceMode = "lines" | "sentences";
type CharDrag = {
  base: Extract<ChooserState, { kind: "chars" }>;
  pointerId: number;
  x: number;
  y: number;
  anchor: number;
  endpoint: number | null;
};

const closingPunctuation = new Set("，。！？、：；…％）】》〉」』〕”’.,!?:;%)]}");

export const studyIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.5 5.5a1 1 0 0 1 1-1h3.2c1.7 0 3.2.7 4.3 1.8 1.1-1.1 2.6-1.8 4.3-1.8h3.2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-3.2c-1.7 0-3.2.7-4.3 1.8-1.1-1.1-2.6-1.8-4.3-1.8H4.5a1 1 0 0 1-1-1zM12 6.3v14" />
  </svg>
);

const highlightIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15.2 4.8l4 4L9.5 18.5H5.5v-4l9.7-9.7z" />
    <path d="M4 21h16" />
  </svg>
);

const eraseIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m4 16 4.5 4.5h4L21 12a2 2 0 0 0 0-2.8L15.8 4a2 2 0 0 0-2.8 0l-9 9a2 2 0 0 0 0 3ZM8 9l8 8M12 20.5h9" />
  </svg>
);

const copyIcon = (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="1.8" />
    <path d="M5 15H4.8A1.8 1.8 0 0 1 3 13.2V4.8A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8V5" />
  </svg>
);

function TextActions({ marked, disabled, onAction }: { marked: boolean; disabled: boolean; onAction: (type: TextAction) => void }) {
  const [confirming, setConfirming] = useState(false);
  const confirm = useRef<HTMLButtonElement>(null);
  const keyboard = useRef(false);

  useLayoutEffect(() => {
    if (confirming && keyboard.current) confirm.current?.focus({ preventScroll: true });
  }, [confirming]);

  if (confirming) {
    return (
      <button ref={confirm} type="button" className="confirm-unhighlight" aria-disabled={disabled || undefined} onClick={() => !disabled && onAction("highlight")}>
        {eraseIcon}
        确认移除
      </button>
    );
  }

  function toggleHighlight(event: MouseEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (!marked) return onAction("highlight");
    keyboard.current = event.detail === 0;
    setConfirming(true);
  }

  return (
    <div className="text-action-group">
      <button id="body-explain" type="button" aria-disabled={disabled || undefined} onClick={() => onAction("explain")}>
        <ReaderIcon name="explain" size={19} />
        解释
      </button>
      <button id="body-study" type="button" aria-disabled={disabled || undefined} onClick={() => onAction("study")}>
        {studyIcon}
        学习
      </button>
      <button id="body-copy" type="button" aria-disabled={disabled || undefined} onClick={() => onAction("copy")}>
        {copyIcon}
        复制
      </button>
      <button id={marked ? "body-unhighlight" : "body-highlight"} type="button" aria-disabled={disabled || undefined} onClick={toggleHighlight}>
        {marked ? eraseIcon : highlightIcon}
        {marked ? "取消划线" : "划线"}
      </button>
    </div>
  );
}

// Place the same menu next to a saved mark or a live browser range. Never
// scroll the article to make room, as that moves touch selection handles.
function useTextPopover(anchor: HighlightToolsAnchor | "selection" | null, dismiss?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const surface = menu?.closest(".reader-article");
    const scroll = surface?.querySelector(".reader-scroll");
    if (!anchor || !menu || !surface || !scroll) return;
    const viewport = window.visualViewport;
    const mark = anchor === "selection" ? null : anchor.element;
    const index = anchor === "selection" ? -1 : Array.from(anchor.element.getClientRects()).findIndex(box => box.top <= anchor.y && anchor.y <= box.bottom);

    // Keep the confirmation within the first three targets, clear of a repeated tap on the eraser.
    let menuWidth = menu.offsetWidth;
    let menuHeight = menu.offsetHeight;
    let eraseStart = menuWidth;
    function place() {
      if (!menu || !surface || !scroll) return;
      const selection = window.getSelection();
      const target = mark || (selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null);
      if (!target || (mark && !mark.isConnected)) {
        menu.style.visibility = "hidden";
        dismiss?.();
        return;
      }
      const bounds = target.getBoundingClientRect();
      const rows = target.getClientRects();
      const viewTop = viewport?.offsetTop ?? 0;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const bottom = viewTop + (viewport?.height ?? window.innerHeight);
      const min = Math.max(viewTop, scroll.getBoundingClientRect().top) + 4;
      const max = Math.min(bottom, surface.querySelector(".article-dock-wrap")?.getBoundingClientRect().top ?? bottom) - 8;
      if (bounds.bottom < min || bounds.top > max) {
        menu.style.visibility = "hidden";
        dismiss?.();
        return;
      }
      menu.style.maxWidth = Math.max(0, width - 16) + "px";
      const confirming = !!menu.querySelector(".confirm-unhighlight");
      if (!confirming) {
        menuWidth = menu.offsetWidth;
        menuHeight = menu.offsetHeight;
        const erase = menu.querySelector("#body-unhighlight");
        if (erase) eraseStart = erase.getBoundingClientRect().left - menu.getBoundingClientRect().left;
      }
      const height = menu.offsetHeight;
      const gap = mark ? 12 : 18;
      const line = rows[index] ?? bounds;
      const below = bounds.bottom + gap;
      const above = bounds.top - gap - height;
      const y = below + menuHeight <= max ? below : above >= min ? above : line.bottom + gap + menuHeight <= max ? line.bottom + gap : line.top - gap - height;
      // A wrapped highlight can end at the opposite edge from the line tapped.
      const edge = (y === below ? rows[rows.length - 1] : y === above ? rows[0] : line) ?? line;
      const center = edge.left + edge.width / 2;
      const span = Math.min(menuWidth, width - 16);
      const start = Math.max(viewLeft + 8, Math.min(center - span / 2, viewLeft + width - span - 8));
      const left = confirming ? start + Math.max(0, Math.min((span - menu.offsetWidth) / 2, eraseStart - menu.offsetWidth - 8)) : start;
      if (!confirming) {
        const tip = center - left;
        menu.dataset.side = y >= line.bottom ? "below" : "above";
        menu.style.setProperty("--anchor-x", Math.round(Math.max(20, Math.min(tip, menu.offsetWidth - 20))) + "px");
      }
      menu.style.left = Math.round(left) + "px";
      menu.style.top = Math.round(Math.max(min, Math.min(y, max - height))) + "px";
      menu.style.visibility = "visible";
    }
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(scroll);
    observer?.observe(menu);
    scroll.addEventListener("scroll", place, { passive: true });
    scroll.addEventListener("load", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    if (!mark) document.addEventListener("selectionchange", place);
    return () => {
      observer?.disconnect();
      scroll.removeEventListener("scroll", place);
      scroll.removeEventListener("load", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      if (!mark) document.removeEventListener("selectionchange", place);
    };
  }, [anchor, dismiss]);
  return ref;
}

type HighlightToolsProps = {
  anchor: HighlightToolsAnchor;
  pending: boolean;
  act: (type: Exclude<TextAction, "highlight"> | "delete") => void;
  dismiss: () => void;
};

export function HighlightTools({ anchor, pending, act, dismiss }: HighlightToolsProps) {
  const ref = useTextPopover(anchor, dismiss);
  useLayoutEffect(() => {
    const toolbar = ref.current;
    if (!toolbar) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && !toolbar.contains(target) && (!target.closest("mark[data-hl]") || target.closest("a"))) dismiss();
    };
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [dismiss, ref]);

  return (
    <div ref={ref} id="body-actions-buttons" className="highlight-tools" role="toolbar" aria-label="划线操作">
      <TextActions
        key={anchor.element.dataset.hl}
        marked
        disabled={pending}
        onAction={type => {
          if (!pending) act(type === "highlight" ? "delete" : type);
        }}
      />
    </div>
  );
}

function previewLabel(kind: ChooserState["kind"]) {
  if (kind === "lines") return "选择行";
  if (kind === "sentences") return "选择句子";
  return "选择文字";
}

type SelectionProps = {
  highlights: ResolvedHighlight[];
  relocating: boolean;
  pending: boolean;
  act: (action: ParagraphAction) => void;
};

export function SelectionTools({ selected, submit, highlights, relocating, pending, act, label }: SelectionProps & { selected: ParagraphSelection | NativeSelection; submit: ChooserSubmit | null; label?: string }) {
  const native = "range" in selected;
  const mark = submit && !relocating ? matchingHighlight(selected, submit, highlights) : undefined;
  const disabled = pending || !submit || (relocating && submit.kind === "ranges" && submit.ranges.length > 1);
  const ref = useTextPopover(native ? "selection" : null);

  function runSubmit(type: SubmitAction) {
    if (disabled) return;
    if (type === "highlight" && mark) act({ type: "delete", id: mark.id });
    else act({ type, submit });
  }

  return (
    <div ref={ref} id="body-actions-buttons" className={native ? "highlight-tools" : undefined} role="toolbar" aria-label={label ?? "选中文字操作"} onMouseDown={native ? event => event.preventDefault() : undefined}>
      {relocating ? (
        <button id="body-highlight" type="button" aria-disabled={disabled || undefined} onClick={() => runSubmit("relocate")}>
          {highlightIcon}
          更新划线
        </button>
      ) : (
        <TextActions key={mark?.id} marked={Boolean(mark)} disabled={disabled} onAction={runSubmit} />
      )}
    </div>
  );
}

export function ParagraphChooser({ selected, highlights, relocating, pending, dismiss, act, toast }: SelectionProps & { selected: ParagraphSelection; dismiss: () => void; toast?: string }) {
  const lines = useMemo(() => resolveParagraphLines(selected.paragraph), [selected.paragraph]);
  const lineSentenceCounts = useMemo(() => lines.map(line => resolveLineSentences(line).length), [lines]);
  const [chooser, setChooser] = useState<ChooserState>(() => createChooserState(lines));
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const linesScrollTopRef = useRef(0);
  const sentencesScrollTopRef = useRef(0);
  const pressRef = useRef<PressHandle | null>(null);
  const releaseGuardRef = useRef<(() => void) | null>(null);
  const lastTouchRef = useRef(-Infinity);
  const charDragRef = useRef<CharDrag | null>(null);

  const activeTarget = chooser.kind === "chars" ? chooser.target : null;
  const charTokens = useMemo(() => (activeTarget ? tokenizeGraphemes(activeTarget.quote, activeTarget.start) : []), [activeTarget]);
  const selectableCharCount = useMemo(() => charTokens.reduce((count, token) => count + (token.kind === "token" ? 1 : 0), 0), [charTokens]);
  const submit = chooserSubmit(chooser, selected.paragraph, lines, charTokens);
  const multiRange = relocating && submit?.kind === "ranges" && submit.ranges.length > 1;
  const parent = chooser.kind === "lines" ? null : chooser.parent;
  const defaultScope = submit?.kind === "paragraph" ? "整段" : submit?.kind === "focus" ? (parent?.kind === "lines" ? "整行" : "整句") : null;
  const hint = multiRange ? "请选择连续内容" : parent && defaultScope ? `未选择时默认${defaultScope}` : null;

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
    else charDragRef.current = null;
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

  function onCharTouchStart(event: TouchEvent<HTMLButtonElement>) {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0]!;
    // Chrome can retarget a tap in a space to a nearby character before dispatching click.
    if (!document.elementFromPoint(touch.clientX, touch.clientY)?.classList.contains("token-space")) return;
    releaseGuardRef.current?.();
    releaseGuardRef.current = installReleaseGuard();
  }

  function onCharPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (chooser.kind !== "chars" || charDragRef.current || !event.isPrimary || event.button !== 0) return;
    const { currentTarget, pointerId, clientX, clientY } = event;
    currentTarget.setPointerCapture(pointerId);
    charDragRef.current = { base: chooser, pointerId, x: clientX, y: clientY, anchor: Number(currentTarget.dataset.char), endpoint: null };
  }

  function onCharPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = charDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("#body-preview button[data-char]");
    const endpoint = hit ? Number(hit.dataset.char) : (drag.endpoint ?? drag.anchor);
    if (endpoint === drag.endpoint) return;
    if (drag.endpoint === null) {
      if (endpoint === drag.anchor && Math.abs(event.clientX - drag.x) <= MOVE_SLOP_PX && Math.abs(event.clientY - drag.y) <= MOVE_SLOP_PX) return;
      releaseGuardRef.current?.();
      releaseGuardRef.current = installReleaseGuard();
    }
    drag.endpoint = endpoint;
    setChooser(selectCharRange(drag.base, drag.anchor, endpoint, selectableCharCount));
  }

  function onCharPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (charDragRef.current?.pointerId === event.pointerId) charDragRef.current = null;
  }

  function onCharPointerCancel(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = charDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    charDragRef.current = null;
    if (drag.endpoint === null) return;
    releaseGuardRef.current?.();
    releaseGuardRef.current = null;
    setChooser(drag.base);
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

  function characterChoices(selected: ReadonlySet<number>) {
    const choices: ReactNode[] = [];
    let charIndex = 0;

    function button(index: number) {
      const ordinal = charIndex++;
      return (
        <button
          key={index}
          type="button"
          className="token"
          data-char={ordinal}
          aria-pressed={selected.has(ordinal)}
          onTouchStart={onCharTouchStart}
          onPointerDown={onCharPointerDown}
          onPointerMove={onCharPointerMove}
          onPointerUp={onCharPointerUp}
          onPointerCancel={onCharPointerCancel}
          onLostPointerCapture={onCharPointerCancel}
          onContextMenu={event => event.preventDefault()}
          onClick={() => setChooser(current => toggleCharChoice(current, ordinal, selectableCharCount))}
        >
          {charTokens[index]!.text}
        </button>
      );
    }

    for (let index = 0; index < charTokens.length; index++) {
      const token = charTokens[index]!;
      if (token.kind === "space") {
        choices.push(<span key={index} className={token.text.includes("\n") ? "token-break" : "token-space"} aria-hidden="true" />);
        continue;
      }
      const first = index;
      const buttons = [button(index)];
      while (index + 1 < charTokens.length && closingPunctuation.has(charTokens[index + 1]!.text)) buttons.push(button(++index));
      choices.push(
        buttons.length === 1 ? (
          buttons[0]
        ) : (
          <span key={first} className="token-group">
            {buttons}
          </span>
        ),
      );
    }
    return choices;
  }

  return (
    <ReaderDialog id="zen-dialog" label="专注摘录" dismiss={dismiss} dismissOutside={false}>
      <div id="body-actions" data-mode={chooser.kind}>
        <div id="body-preview-scroll" ref={previewScrollRef}>
          <div className="zen-page reader-column">
            <div className="zen-quote-mark" aria-hidden="true" />
            <div id="body-preview" role="group" aria-label={previewLabel(chooser.kind)}>
              {chooser.kind === "chars" ? characterChoices(chooser.selectedChars) : chooser.kind === "lines" ? choiceRows(lines, chooser.selectedLines, "lines") : choiceRows(chooser.sentences, chooser.selectedSentences, "sentences", chooser.line.quote)}
            </div>
          </div>
        </div>
        <div className="zen-toast" role="status" aria-live="polite" aria-atomic="true">
          {toast && <span>{toast}</span>}
        </div>
        {hint && (
          <div className="zen-hint" role="status">
            {hint}
          </div>
        )}
        <div id="zen-tools">
          <SelectionTools selected={selected} submit={submit} highlights={highlights} relocating={relocating} pending={pending} act={act} label={defaultScope ? `${defaultScope}操作` : undefined} />
          {parent && (
            <button
              id="body-back"
              type="button"
              className="zen-exit"
              aria-label="返回"
              onClick={event => {
                clearPress();
                setChooser(returnToParentChoice);
                if (event.detail !== 0) return;
                const attribute = parent.kind === "lines" ? "data-line" : "data-sentence";
                requestAnimationFrame(() => {
                  const target = document.querySelector<HTMLElement>(`#body-preview .line-item[${attribute}="${parent.focusIndex}"]`) ?? document.querySelector<HTMLElement>("#body-preview .line-item");
                  target?.focus({ preventScroll: true });
                });
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m14.5 6-6 6 6 6" />
              </svg>
            </button>
          )}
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
        </div>
      </div>
    </ReaderDialog>
  );
}
