export type ScrollRange = {
  scrollHeight: number;
  clientHeight: number;
};

// A reader-scroll class is not a scrollport. Chrome 73-80 drop :has(), so the
// column grows with the article and the document is what actually scrolls.
export function readingUsesColumn(readerColumn: boolean, column: ScrollRange, documentRange: ScrollRange): boolean {
  if (!readerColumn) return false;
  if (column.scrollHeight - column.clientHeight > 1) return true;
  return documentRange.scrollHeight - documentRange.clientHeight <= 1;
}

export function progressRatio(scrollTop: number, range: ScrollRange): number {
  const max = Math.max(0, range.scrollHeight - range.clientHeight);
  if (max <= 0) return 1;
  return Math.min(1, Math.max(0, scrollTop / max));
}

export function columnPageDelta(direction: -1 | 1, clientHeight: number): number {
  return direction * Math.max(80, clientHeight);
}

export function windowPageDelta(direction: -1 | 1, visibleHeight: number, lineHeight: number, scrollTop: number): number {
  const delta = direction * Math.max(1, visibleHeight - lineHeight);
  return direction < 0 && scrollTop + delta <= 1 ? -scrollTop : delta;
}

export function gutterSide(clientX: number, left: number, right: number): -1 | 0 | 1 {
  return clientX < left ? -1 : clientX > right ? 1 : 0;
}

export function elementIsReadingScrollport(element: HTMLElement): boolean {
  const root = document.scrollingElement instanceof HTMLElement ? document.scrollingElement : document.documentElement;
  return readingUsesColumn(element.classList.contains("reader-scroll"), { scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }, { scrollHeight: root.scrollHeight, clientHeight: root.clientHeight });
}
