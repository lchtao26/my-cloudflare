import { useLayoutEffect, useRef, type ReactNode } from "react";

export function ReaderDialog({ id, className, label, dismiss, dismissOutside = true, children }: { id: string; className?: string; label: string; dismiss: () => void; dismissOutside?: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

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

export function ArticlePanelClose() {
  return (
    <button className="article-panel-close" type="button" aria-label="关闭" onClick={event => event.currentTarget.closest("dialog")?.close()}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" />
      </svg>
    </button>
  );
}
