import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export function ArticleMenu({ favorite, pending, hasOriginal, showOriginal, toggleOriginal, toggleFavorite, share }: { favorite: boolean; pending: boolean; hasOriginal: boolean; showOriginal: boolean; toggleOriginal: () => void; toggleFavorite: () => void; share: () => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const keyboardOpen = useRef(false);
  const nativePopover = () => Boolean(menu.current?.showPopover);
  const items = () => [...(group.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];

  useEffect(() => {
    if (typeof ToggleEvent !== "undefined" && "source" in ToggleEvent.prototype) return;
    const anchor = `--article-menu-${id.replace(/[^a-zA-Z0-9]/g, "")}`;
    trigger.current?.style.setProperty("anchor-name", anchor);
    menu.current?.style.setProperty("position-anchor", anchor);
  }, [id]);

  function close(restoreFocus = false) {
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
    if (nativePopover() && menu.current?.matches(":popover-open")) menu.current.hidePopover();
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  function keys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      close(true);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      if ("focusGroup" in HTMLElement.prototype && event.key.startsWith("Arrow")) return;
      const controls = items();
      const index = controls.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + controls.length) % controls.length;
      event.preventDefault();
      controls[next]?.focus();
    }
  }

  function action(run: () => void) {
    run();
    close(true);
  }

  return (
    <div className="article-menu">
      <button
        ref={trigger}
        id={`${id}-trigger`}
        className="related-menu-button"
        type="button"
        aria-label="文章操作"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        {...{ commandfor: id, command: "toggle-popover" }}
        onClick={event => {
          keyboardOpen.current = event.detail === 0;
          if ("commandForElement" in HTMLButtonElement.prototype && nativePopover()) return;
          if (nativePopover()) menu.current?.togglePopover({ source: event.currentTarget });
          else {
            setOpen(value => !value);
            if (!open && keyboardOpen.current) requestAnimationFrame(() => items()[0]?.focus());
          }
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            close(true);
            return;
          }
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          if (open) items()[0]?.focus();
          else event.currentTarget.click();
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="article-menu-popup"
        data-open={open ? "" : undefined}
        onToggle={event => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (opened && keyboardOpen.current) items()[0]?.focus();
          keyboardOpen.current = false;
        }}
        onKeyDown={keys}
      >
        <div
          ref={node => {
            group.current = node;
            if (!node) return;
            node.setAttribute("focusgroup", "menu nomemory");
            if (!("focusGroup" in HTMLElement.prototype)) {
              node.setAttribute("role", "menu");
              node.querySelectorAll("button").forEach(button => {
                button.setAttribute("role", "menuitem");
                button.tabIndex = -1;
              });
            }
          }}
          aria-labelledby={`${id}-trigger`}
        >
          <button type="button" disabled={pending} onClick={() => action(toggleFavorite)}>
            {favorite ? "取消收藏" : "收藏"}
          </button>
          <button type="button" onClick={() => action(share)}>
            分享
          </button>
          {hasOriginal && (
            <button type="button" onClick={() => action(toggleOriginal)}>
              {showOriginal ? "显示翻译" : "显示原文"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
