import { useLayoutEffect, useRef } from "react";
import type { HighlightToolsAnchor } from "./chrome.ts";

// The native touch menu and its handles are outside the DOM.
function touchDockTop(bounds: DOMRect, min: number, max: number, height: number) {
  const above = bounds.top - min;
  const below = max - bounds.bottom;
  const menuGap = 80;
  const handleGap = 24;
  if (below >= height + menuGap) return max - height;
  if (above >= height + menuGap) return min;
  // A long range can leave a handle at each edge.
  const inside = (Math.min(max, bounds.bottom) - Math.max(min, bounds.top) - height) / 2;
  if (inside >= menuGap || (inside >= handleGap && Math.max(above, below) < height + handleGap)) {
    const gap = Math.min(menuGap, inside);
    const center = (min + max - height) / 2;
    return Math.max(bounds.top + gap, Math.min(center, bounds.bottom - gap - height));
  }
  if (above < 0 && below < height + handleGap) return min;
  if (below < 0 && above < height + handleGap) return max - height;
  return below >= above ? max - height : min;
}

function placeBesideText(bounds: DOMRect, rows: DOMRectList, index: number, min: number, max: number, height: number, native: boolean, articleBottom: number) {
  const gap = native ? 18 : 12;
  if (articleBottom + gap + height <= max) return { below: true, edge: rows[rows.length - 1] ?? bounds, y: articleBottom + gap };
  const above = bounds.top - min;
  const below = max - bounds.bottom;
  if (above >= height + gap && (native || below < height + gap)) {
    return { below: false, edge: rows[0] ?? bounds, y: bounds.top - height - gap };
  }
  if (below >= height + gap) {
    return { below: true, edge: rows[rows.length - 1] ?? bounds, y: bounds.bottom + gap };
  }
  const line = rows[index] ?? bounds;
  const useBelow = max - line.bottom >= line.top - min;
  return { below: useBelow, edge: line, y: useBelow ? line.bottom + gap : line.top - gap - height };
}

// Place the same menu next to a saved mark or a live browser range. Never
// scroll the article to make room, as that moves touch selection handles.
export function useTextPopover(anchor: HighlightToolsAnchor | Range | null, dismiss?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const surface = menu?.closest(".reader-article");
    const scroll = surface?.querySelector(".reader-scroll");
    const article = scroll?.querySelector("article");
    if (!anchor || !menu || !surface || !scroll) return;
    const viewport = window.visualViewport;
    const native = anchor instanceof Range;
    const dock = native && document.documentElement.dataset.readerPointer === "touch";
    const target = native ? anchor : anchor.element;
    const index = native ? -1 : Array.from(target.getClientRects()).findIndex(box => box.top <= anchor.y && anchor.y <= box.bottom);

    // Keep the confirmation within the first three targets, clear of a repeated tap on the eraser.
    let menuWidth = menu.offsetWidth;
    let menuHeight = menu.offsetHeight;
    let eraseStart = menuWidth;
    function place() {
      if (!menu || !surface || !scroll) return;
      const bounds = target.getBoundingClientRect();
      const viewTop = viewport?.offsetTop ?? 0;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const bottom = viewTop + (viewport?.height ?? window.innerHeight);
      const scrollBox = scroll.getBoundingClientRect();
      const min = Math.max(viewTop, scrollBox.top) + 4;
      const max = Math.min(bottom, scrollBox.bottom, surface.querySelector(".article-dock-wrap")?.getBoundingClientRect().top ?? bottom) - 8;
      if (bounds.bottom <= min || bounds.top >= max || bounds.right <= viewLeft || bounds.left >= viewLeft + width) {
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
      let center, y;
      if (dock) {
        const safeBottom = parseFloat(getComputedStyle(menu).getPropertyValue("--tool-safe-bottom")) || 0;
        center = viewLeft + width / 2;
        y = touchDockTop(bounds, min, max - safeBottom - 6, menuHeight);
        menu.dataset.side = "dock";
      } else {
        const placement = placeBesideText(bounds, target.getClientRects(), index, min, max, menuHeight, native, article?.getBoundingClientRect().bottom ?? max);
        center = placement.edge.left + placement.edge.width / 2;
        y = placement.y;
        menu.dataset.side = placement.below ? "below" : "above";
      }
      const span = Math.min(menuWidth, width - 16);
      const start = Math.max(viewLeft + 8, Math.min(center - span / 2, viewLeft + width - span - 8));
      const left = confirming ? start + Math.max(0, Math.min((span - menu.offsetWidth) / 2, eraseStart - menu.offsetWidth - 8)) : start;
      if (!confirming && !dock) {
        const tip = center - left;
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
    window.addEventListener("scroll", place, { passive: true });
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer?.disconnect();
      scroll.removeEventListener("scroll", place);
      scroll.removeEventListener("load", place, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [anchor, dismiss]);
  return ref;
}
