const HOLD_MS = 500;
export const RELEASE_GUARD_MS = 400;
export const MOVE_SLOP_PX = 10;
export const SCROLL_SLOP_PX = 5;

export type PressHandle = { cancel: () => void };

export function pressCancelled(dx: number, dy: number, scrollDelta: number): boolean {
  return Math.abs(dx) > MOVE_SLOP_PX || Math.abs(dy) > MOVE_SLOP_PX || Math.abs(scrollDelta) > SCROLL_SLOP_PX;
}

function scrollOffset(target: HTMLElement | Window) {
  return target instanceof HTMLElement ? target.scrollTop : target.scrollY;
}

export function beginPress(input: { x: number; y: number; scrollers: readonly (HTMLElement | Window)[]; onFire: () => void; onTouchEnd?: () => void }): PressHandle {
  let stopped = false;
  let timer = 0;
  const usePointer = Boolean(window.PointerEvent);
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
    if (usePointer) {
      document.removeEventListener("pointermove", onPointerMove, { capture: true });
      document.removeEventListener("pointerup", onEnd, { capture: true });
      document.removeEventListener("pointercancel", onEnd, { capture: true });
      document.removeEventListener("pointerdown", onPointerDownDoc, { capture: true });
    } else {
      document.removeEventListener("touchmove", onTouchMove, { capture: true });
      document.removeEventListener("touchend", onTouchEndDoc, { capture: true });
      document.removeEventListener("touchcancel", onEnd, { capture: true });
      document.removeEventListener("touchstart", onTouchStartDoc, { capture: true });
      document.removeEventListener("mousemove", onMouseMove, { capture: true });
      document.removeEventListener("mouseup", onEnd, { capture: true });
    }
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
  const onTouchEndDoc = () => {
    input.onTouchEnd?.();
    stop();
  };
  const onMouseMove = (event: MouseEvent) => {
    checkMove(event.clientX, event.clientY);
  };
  const onScroll = () => {
    if (scrollDelta() > SCROLL_SLOP_PX) stop();
  };
  const onEnd = () => stop();

  const capture = { capture: true } as const;
  if (usePointer) {
    document.addEventListener("pointermove", onPointerMove, capture);
    document.addEventListener("pointerup", onEnd, capture);
    document.addEventListener("pointercancel", onEnd, capture);
    document.addEventListener("pointerdown", onPointerDownDoc, capture);
  } else {
    document.addEventListener("touchmove", onTouchMove, capture);
    document.addEventListener("touchend", onTouchEndDoc, capture);
    document.addEventListener("touchcancel", onEnd, capture);
    document.addEventListener("touchstart", onTouchStartDoc, capture);
    document.addEventListener("mousemove", onMouseMove, capture);
    document.addEventListener("mouseup", onEnd, capture);
  }
  for (const target of input.scrollers) target.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("blur", onEnd);
  timer = window.setTimeout(() => {
    stop();
    input.onFire();
  }, HOLD_MS);

  return { cancel: stop };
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
