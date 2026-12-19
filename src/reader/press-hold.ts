import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from "react";

const HOLD_MS = 500;
export const RELEASE_GUARD_MS = 400;
export const MOVE_SLOP_PX = 10;
export const SCROLL_SLOP_PX = 5;

export type PressEvent = ReactPointerEvent | ReactTouchEvent | ReactMouseEvent;

export function usePressHold() {
  const cancel = useRef<(() => void) | null>(null);
  const release = useRef<(() => void) | null>(null);
  const lastTouch = useRef(-Infinity);
  const clearPress = useCallback(() => cancel.current?.(), []);
  const clearGuard = useCallback(() => {
    release.current?.();
    release.current = null;
  }, []);
  useEffect(
    () => () => {
      clearPress();
      clearGuard();
    },
    [clearPress, clearGuard],
  );

  function guardRelease() {
    clearGuard();
    release.current = installReleaseGuard();
  }

  function startPress(event: PressEvent, scrollers: readonly (HTMLElement | Window)[], onHold: () => void) {
    // A device can expose PointerEvent yet deliver only touch events. The first
    // event owns the timer. Either stream can cancel it, including a second finger.
    if ("touches" in event) {
      lastTouch.current = performance.now();
      if (event.touches.length !== 1) return clearPress();
    } else {
      if ("pointerId" in event && !event.isPrimary) return clearPress();
      if (event.button !== 0) return;
      if (event.type === "mousedown" && performance.now() - lastTouch.current < 1000) return;
    }
    if (cancel.current) return;
    const point = "touches" in event ? event.touches[0]! : event;
    cancel.current = beginPress({
      x: point.clientX,
      y: point.clientY,
      scrollers,
      onStop: () => {
        cancel.current = null;
      },
      onFire: () => {
        window.getSelection?.()?.removeAllRanges();
        guardRelease();
        onHold();
      },
    });
  }

  return { startPress, clearPress, guardRelease, clearGuard };
}

export function pressCancelled(dx: number, dy: number, scrollDelta: number): boolean {
  return Math.abs(dx) > MOVE_SLOP_PX || Math.abs(dy) > MOVE_SLOP_PX || Math.abs(scrollDelta) > SCROLL_SLOP_PX;
}

function scrollOffset(target: HTMLElement | Window) {
  return target instanceof HTMLElement ? target.scrollTop : target.scrollY;
}

function beginPress(input: { x: number; y: number; scrollers: readonly (HTMLElement | Window)[]; onFire: () => void; onStop: () => void }) {
  let stopped = false;
  let timer = 0;
  const starts = input.scrollers.map(scrollOffset);
  const scrollDelta = () => {
    let max = 0;
    input.scrollers.forEach((target, index) => {
      max = Math.max(max, Math.abs(scrollOffset(target) - starts[index]!));
    });
    return max;
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    input.onStop();
    document.removeEventListener("pointermove", onPointerMove, { capture: true });
    document.removeEventListener("pointerup", onEnd, { capture: true });
    document.removeEventListener("pointercancel", onEnd, { capture: true });
    document.removeEventListener("pointerdown", onPointerDownDoc, { capture: true });
    document.removeEventListener("touchmove", onTouchMove, { capture: true });
    document.removeEventListener("touchend", onEnd, { capture: true });
    document.removeEventListener("touchcancel", onEnd, { capture: true });
    document.removeEventListener("touchstart", onTouchStartDoc, { capture: true });
    document.removeEventListener("mousemove", onMouseMove, { capture: true });
    document.removeEventListener("mouseup", onEnd, { capture: true });
    for (const target of input.scrollers) target.removeEventListener("scroll", onScroll);
    window.removeEventListener("blur", onEnd);
  };
  const checkMove = (nextX: number, nextY: number) => {
    if (pressCancelled(nextX - input.x, nextY - input.y, scrollDelta())) stop();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.isPrimary) checkMove(event.clientX, event.clientY);
  };
  const onPointerDownDoc = (event: PointerEvent) => {
    if (!event.isPrimary) stop();
  };
  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length !== 1) return stop();
    const touch = event.touches[0]!;
    checkMove(touch.clientX, touch.clientY);
  };
  const onTouchStartDoc = (event: TouchEvent) => {
    if (event.touches.length !== 1) stop();
  };
  const onMouseMove = (event: MouseEvent) => {
    checkMove(event.clientX, event.clientY);
  };
  const onScroll = () => {
    if (scrollDelta() > SCROLL_SLOP_PX) stop();
  };
  const onEnd = () => stop();

  const capture = { capture: true } as const;
  document.addEventListener("pointermove", onPointerMove, capture);
  document.addEventListener("pointerup", onEnd, capture);
  document.addEventListener("pointercancel", onEnd, capture);
  document.addEventListener("pointerdown", onPointerDownDoc, capture);
  document.addEventListener("touchmove", onTouchMove, capture);
  document.addEventListener("touchend", onEnd, capture);
  document.addEventListener("touchcancel", onEnd, capture);
  document.addEventListener("touchstart", onTouchStartDoc, capture);
  document.addEventListener("mousemove", onMouseMove, capture);
  document.addEventListener("mouseup", onEnd, capture);
  for (const target of input.scrollers) target.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("blur", onEnd);
  timer = window.setTimeout(() => {
    stop();
    input.onFire();
  }, HOLD_MS);

  return stop;
}

/** Swallow the click that follows a completed hold, then expire. */
export function installReleaseGuard(target: EventTarget = window): () => void {
  let released = false;
  let active = true;
  let expireTimer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (!active) return;
    active = false;
    if (expireTimer !== null) clearTimeout(expireTimer);
    expireTimer = null;
    target.removeEventListener("click", onClickCapture, { capture: true });
    target.removeEventListener("pointerup", onRelease, { capture: true });
    target.removeEventListener("pointercancel", onRelease, { capture: true });
    target.removeEventListener("touchend", onRelease, { capture: true });
    target.removeEventListener("touchcancel", onRelease, { capture: true });
    target.removeEventListener("mouseup", onRelease, { capture: true });
    target.removeEventListener("blur", onRelease, { capture: true });
    target.removeEventListener("pointerdown", onNextInteraction, { capture: true });
    target.removeEventListener("touchstart", onNextInteraction, { capture: true });
    target.removeEventListener("keydown", onNextInteraction, { capture: true });
  };
  const onClickCapture = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (released) stop();
  };
  const onRelease = () => {
    if (released) return;
    released = true;
    expireTimer = setTimeout(stop, RELEASE_GUARD_MS);
  };
  const onNextInteraction = (event: Event) => {
    if (typeof PointerEvent !== "undefined" && event instanceof PointerEvent && !event.isPrimary) return;
    if (typeof TouchEvent !== "undefined" && event instanceof TouchEvent && event.touches.length !== 1) return;
    stop();
  };
  const capture = { capture: true } as const;
  target.addEventListener("click", onClickCapture, capture);
  target.addEventListener("pointerup", onRelease, capture);
  target.addEventListener("pointercancel", onRelease, capture);
  target.addEventListener("touchend", onRelease, capture);
  target.addEventListener("touchcancel", onRelease, capture);
  target.addEventListener("mouseup", onRelease, capture);
  target.addEventListener("blur", onRelease, capture);
  target.addEventListener("pointerdown", onNextInteraction, capture);
  target.addEventListener("touchstart", onNextInteraction, capture);
  target.addEventListener("keydown", onNextInteraction, capture);
  return stop;
}
