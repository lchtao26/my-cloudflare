import { useCallback, useRef, useState } from "react";

const REFRESH_DISTANCE = 80;
const REFRESH_OFFSET = 44;
const MAX_OFFSET = 88;
type PullState = "idle" | "pulling" | "ready" | "refreshing";

export function usePullToRefresh(reload: () => Promise<void>) {
  const [state, setState] = useState<PullState>("idle");
  const [error, setError] = useState(false);
  const surface = useRef<HTMLElement | null>(null);
  const frame = useRef<number | null>(null);
  const inFlight = useRef(false);

  const settle = useCallback((offset: number) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const element = surface.current;
    if (!element) return;
    delete element.dataset.pullDragging;
    element.style.setProperty("--pull-offset", `${offset}px`);
    element.style.setProperty("--pull-progress", offset > 0 ? "1" : "0");
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(false);
    setState("refreshing");
    settle(REFRESH_OFFSET);
    try {
      if (!navigator.onLine) throw new Error("Offline");
      await reload();
    } catch {
      if (surface.current) setError(true);
    } finally {
      inFlight.current = false;
      if (surface.current) {
        settle(0);
        setState("idle");
      }
    }
  }, [reload, settle]);

  const surfaceRef = useCallback(
    (element: HTMLElement | null) => {
      surface.current = element;
      if (!element) return;
      let pull: { id: number; x: number; y: number; distance: number; dragging: boolean } | null = null;

      function cancel() {
        if (pull?.dragging && !inFlight.current) {
          settle(0);
          setState("idle");
        }
        pull = null;
      }

      function start(event: TouchEvent) {
        cancel();
        if (inFlight.current || window.scrollY > 0 || event.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1 || (event.target instanceof Element && event.target.closest("dialog,nav,button,input,textarea,select"))) return;
        const touch = event.touches[0]!;
        pull = { id: touch.identifier, x: touch.clientX, y: touch.clientY, distance: 0, dragging: false };
      }

      function move(event: TouchEvent) {
        if (!pull) return;
        const touch = event.touches[0];
        if (inFlight.current || event.touches.length !== 1 || touch?.identifier !== pull.id || window.scrollY > 0) {
          cancel();
          return;
        }
        const dx = Math.abs(touch.clientX - pull.x);
        const dy = touch.clientY - pull.y;
        if (!pull.dragging) {
          if (Math.max(dx, Math.abs(dy)) < 4) return;
          if (dy <= dx) {
            cancel();
            return;
          }
          pull.dragging = true;
          element!.dataset.pullDragging = "true";
          setError(false);
        }
        if (event.cancelable) event.preventDefault();
        pull.distance = Math.max(0, dy);
        setState(pull.distance >= REFRESH_DISTANCE ? "ready" : "pulling");
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          if (!pull) return;
          const offset = (MAX_OFFSET * pull.distance) / (MAX_OFFSET + pull.distance);
          element!.style.setProperty("--pull-offset", `${offset}px`);
          element!.style.setProperty("--pull-progress", String(Math.min(1, pull.distance / REFRESH_DISTANCE)));
        });
      }

      function end(event: TouchEvent) {
        const finished = pull;
        pull = null;
        if (!finished?.dragging) return;
        if (event.cancelable) event.preventDefault();
        if (event.touches.length === 0 && finished.distance >= REFRESH_DISTANCE) void refresh();
        else {
          settle(0);
          setState("idle");
        }
      }

      element.addEventListener("touchstart", start, { passive: true });
      element.addEventListener("touchmove", move, { passive: false });
      element.addEventListener("touchend", end, { passive: false });
      element.addEventListener("touchcancel", cancel);
      return () => {
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = null;
        surface.current = null;
        element.removeEventListener("touchstart", start);
        element.removeEventListener("touchmove", move);
        element.removeEventListener("touchend", end);
        element.removeEventListener("touchcancel", cancel);
      };
    },
    [refresh, settle],
  );

  return {
    surfaceRef,
    state,
    label: state === "refreshing" ? "正在刷新" : state === "ready" ? "松手刷新" : state === "pulling" ? "下拉刷新" : "",
    error,
    refreshing: state === "refreshing",
    refresh,
  };
}
