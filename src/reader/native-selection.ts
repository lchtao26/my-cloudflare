import { fieldParagraphs, type NativeSelection } from "./chrome.ts";
import type { ReaderArticle } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { quoteBetween } from "./quote-slice.ts";

function paragraphAt(node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>(".excerpt-body > [data-paragraph]");
}

function offsetIn(paragraph: HTMLElement, node: Node, offset: number) {
  const prefix = document.createRange();
  prefix.setStart(paragraph, 0);
  prefix.setEnd(node, offset);
  return canonicalText(prefix.toString()).length;
}

function readSelection(main: HTMLElement, data: ReaderArticle): NativeSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  // A whole paragraph can be delimited by child indexes on the body. Move
  // those endpoints inside the paragraph without moving the browser handles.
  const anchor = selection.getRangeAt(0).cloneRange();
  const { startContainer, endContainer, startOffset, endOffset } = anchor;
  if (startContainer instanceof Element && startContainer.matches(".excerpt-body")) {
    const first = startContainer.childNodes[startOffset];
    if (!first) return null;
    anchor.setStart(first, 0);
  }
  if (endContainer instanceof Element && endContainer.matches(".excerpt-body")) {
    const last = endContainer.childNodes[endOffset - 1];
    if (!last) return null;
    anchor.setEnd(last, last.childNodes.length);
  }
  const first = paragraphAt(anchor.startContainer);
  const last = paragraphAt(anchor.endContainer);
  if (!first || !last || !main.contains(first) || first.parentElement !== last.parentElement) return null;
  const field = first.dataset.field;
  if (field !== last.dataset.field || (field !== "original" && field !== "translation" && field !== "terms")) return null;
  const paragraphs = fieldParagraphs(data, field);
  const from = paragraphs[Number(first.dataset.sourceIndex)];
  const to = paragraphs[Number(last.dataset.sourceIndex)];
  if (!from || !to) return null;
  const start = from.start + offsetIn(first, anchor.startContainer, anchor.startOffset);
  const end = to.start + offsetIn(last, anchor.endContainer, anchor.endOffset);
  if (end <= start) return null;
  const quote = selection.toString().trim();
  const text = canonicalText(quote);
  if (text.length !== end - start || text !== canonicalText(quoteBetween(paragraphs, start, end))) return null;
  return { kind: "native", field, range: { start, end, quote }, anchor };
}

export function watchNativeSelection(main: HTMLElement, data: ReaderArticle, update: (selection: NativeSelection | null) => void) {
  let drag: number | null = null;
  function sync() {
    if (drag === null) update(readSelection(main, data));
  }
  function beginDrag(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
    drag = event.pointerId;
    update(null);
  }
  function finishDrag(event: PointerEvent) {
    if (drag !== event.pointerId) return;
    drag = null;
    sync();
  }
  sync();
  main.addEventListener("pointerdown", beginDrag);
  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);
  document.addEventListener("selectionchange", sync);
  return () => {
    main.removeEventListener("pointerdown", beginDrag);
    document.removeEventListener("pointerup", finishDrag);
    document.removeEventListener("pointercancel", finishDrag);
    document.removeEventListener("selectionchange", sync);
  };
}
