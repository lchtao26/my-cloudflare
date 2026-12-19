import { useLayoutEffect, useRef, type ReactNode } from "react";

type DialogProps = { id: string; className?: string; label: string; dismiss: () => void; dismissOutside?: boolean; children: ReactNode };

function enableSheetDrag(dialog: HTMLDialogElement) {
  const grip = dialog.querySelector<HTMLElement>(".article-sheet-grip");
  if (!grip) return;
  let drag: { x: number; y: number; offset: number; active: boolean } | undefined;

  function start(x: number, y: number) {
    drag = { x, y, offset: 0, active: false };
  }

  function move(x: number, y: number, event: Event) {
    if (!drag) return;
    const sideways = Math.abs(x - drag.x);
    const down = y - drag.y;
    if (!drag.active) {
      if (Math.max(sideways, Math.abs(down)) < 6) return;
      if (down <= sideways || !event.cancelable) {
        drag = undefined;
        return;
      }
      drag.active = true;
      dialog.setAttribute("data-sheet-dragging", "");
    }
    event.preventDefault();
    drag.offset = Math.max(0, down);
    dialog.style.setProperty("--sheet-drag", `${drag.offset}px`);
  }

  function reset() {
    drag = undefined;
    dialog.removeAttribute("data-sheet-dragging");
    dialog.style.removeProperty("--sheet-drag");
  }

  function end(event: Event) {
    const dismiss = drag && drag.offset >= 76;
    if (drag?.active) event.preventDefault();
    reset();
    if (dismiss && dialog.open) dialog.close();
  }

  function touchStart(event: TouchEvent) {
    reset();
    const target = event.target;
    if (event.touches.length !== 1 || !(target instanceof Element)) return;
    const scroll = target.closest(".article-sheet-scroll, .search-body");
    if (grip?.contains(target) || (scroll && scroll.scrollTop <= 0)) {
      const touch = event.touches[0];
      start(touch.clientX, touch.clientY);
    }
  }

  function touchMove(event: TouchEvent) {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    move(touch.clientX, touch.clientY, event);
  }

  function mouseStart(event: PointerEvent) {
    if (event.pointerType === "touch" || event.button !== 0) return;
    grip?.setPointerCapture(event.pointerId);
    start(event.clientX, event.clientY);
  }

  function mouseMove(event: PointerEvent) {
    if (event.pointerType !== "touch") move(event.clientX, event.clientY, event);
  }

  function mouseEnd(event: PointerEvent) {
    if (event.pointerType !== "touch") end(event);
  }

  function mouseCancel(event: PointerEvent) {
    if (event.pointerType !== "touch") reset();
  }

  dialog.addEventListener("touchstart", touchStart, { passive: true });
  // Cancel a recognized pull before the browser scrolls or turns it into a tap.
  dialog.addEventListener("touchmove", touchMove, { passive: false });
  dialog.addEventListener("touchend", end);
  dialog.addEventListener("touchcancel", reset);
  grip.addEventListener("pointerdown", mouseStart);
  grip.addEventListener("pointermove", mouseMove);
  grip.addEventListener("pointerup", mouseEnd);
  grip.addEventListener("lostpointercapture", mouseCancel);
  return () => {
    dialog.removeEventListener("touchstart", touchStart);
    dialog.removeEventListener("touchmove", touchMove);
    dialog.removeEventListener("touchend", end);
    dialog.removeEventListener("touchcancel", reset);
    grip.removeEventListener("pointerdown", mouseStart);
    grip.removeEventListener("pointermove", mouseMove);
    grip.removeEventListener("pointerup", mouseEnd);
    grip.removeEventListener("lostpointercapture", mouseCancel);
    reset();
  };
}

export function ReaderDialog({ id, className, label, dismiss, dismissOutside = true, sheet = false, children }: DialogProps & { sheet?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    // Focus the close button when the sheet opens so a search field stays inactive.
    if (sheet) node.querySelector(".article-panel-close, .search-cancel")?.setAttribute("autofocus", "");
    if (!node.open) node.showModal();
    if (sheet) return enableSheetDrag(node);
  }, [sheet]);

  function outside(node: HTMLDialogElement, x: number, y: number) {
    const bounds = node.getBoundingClientRect();
    return x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
  }

  return (
    <dialog
      id={id}
      className={className}
      ref={dialog}
      aria-label={label}
      closedby={dismissOutside ? "any" : "closerequest"}
      onClose={dismiss}
      onPointerDown={event => {
        pressedOutside.current = dismissOutside && !("closedBy" in event.currentTarget) && outside(event.currentTarget, event.clientX, event.clientY);
      }}
      onPointerCancel={() => {
        pressedOutside.current = false;
      }}
      onClick={event => {
        if (pressedOutside.current && outside(event.currentTarget, event.clientX, event.clientY)) {
          event.currentTarget.close();
        }
        pressedOutside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}

export function ArticleSheet({ children, ...props }: Omit<DialogProps, "className" | "dismissOutside">) {
  return (
    <ReaderDialog {...props} className="article-sheet" sheet>
      <div className="article-sheet-grip" aria-hidden="true" />
      {children}
    </ReaderDialog>
  );
}
