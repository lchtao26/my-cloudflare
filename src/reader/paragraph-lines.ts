import type { ReaderParagraph } from "./data.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { quoteBetween } from "./quote-slice.ts";
import { splitGraphemes, tokenRanges, tokenizeGraphemes, type Token, type TokenRange } from "./tokenize.ts";

export type ParagraphLine = TokenRange;

export type TextRect = {
  top: number;
  bottom: number;
  width: number;
  height: number;
};

export type MeasuredTextNode = {
  data: string;
  measureRects: (start: number, end: number) => readonly TextRect[];
};

export type ChooserState =
  | {
      kind: "lines";
      selectedLines: ReadonlySet<number>;
    }
  | {
      kind: "chars";
      line: ParagraphLine;
      lineIndex: number;
      selectedChars: ReadonlySet<number>;
      returnLines: ReadonlySet<number> | null;
    };

export type ChooserSubmit = { kind: "paragraph" } | { kind: "ranges"; ranges: TokenRange[] } | { kind: "disabled" };

export type ChooserLeftAction = "close" | "back";

type LineBand = { top: number; bottom: number };
type Segment = { utf16Start: number; utf16End: number; canonStart: number; canonEnd: number };

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function isSameLineBand(a: LineBand, b: LineBand): boolean {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const minHeight = Math.min(a.bottom - a.top, b.bottom - b.top);
  return minHeight > 0 && overlap > minHeight * 0.5;
}

function unionBand(rects: readonly LineBand[]): LineBand {
  let top = rects[0]!.top;
  let bottom = rects[0]!.bottom;
  for (let i = 1; i < rects.length; i++) {
    const rect = rects[i]!;
    if (rect.top < top) top = rect.top;
    if (rect.bottom > bottom) bottom = rect.bottom;
  }
  return { top, bottom };
}

function pickUsableRects(rects: readonly TextRect[]): LineBand[] {
  const nonEmpty: LineBand[] = [];
  const heightOnly: LineBand[] = [];
  for (const rect of rects) {
    if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom) || rect.bottom <= rect.top || rect.height <= 0) continue;
    const band = { top: rect.top, bottom: rect.bottom };
    if (rect.width > 0) nonEmpty.push(band);
    else heightOnly.push(band);
  }
  return nonEmpty.length > 0 ? nonEmpty : heightOnly;
}

function pickPrimaryBand(rects: readonly TextRect[]): LineBand | null {
  const usable = pickUsableRects(rects);
  return usable.length > 0 ? unionBand(usable) : null;
}

function isValidParagraphLines(lines: readonly ParagraphLine[], paragraph: ReaderParagraph): boolean {
  if (paragraph.end <= paragraph.start) return lines.length === 0;
  if (lines.length === 0) return false;
  let expected = paragraph.start;
  for (const line of lines) {
    if (line.start !== expected || line.end <= line.start) return false;
    const clean = canonicalText(line.quote);
    if (clean.length !== line.end - line.start || LONE_SURROGATE.test(clean)) return false;
    expected = line.end;
  }
  return expected === paragraph.end;
}

export function fallbackParagraphLines(paragraph: ReaderParagraph): ParagraphLine[] {
  if (paragraph.end <= paragraph.start) return [];
  const lines: ParagraphLine[] = [];
  let cursor = paragraph.start;
  for (const chunk of paragraph.quote.split("\n")) {
    const width = canonicalText(chunk).length;
    if (width === 0) continue;
    const start = cursor;
    const end = cursor + width;
    cursor = end;
    lines.push({ start, end, quote: quoteBetween([paragraph], start, end) });
  }
  if (isValidParagraphLines(lines, paragraph)) return lines;
  const quote = quoteBetween([paragraph], paragraph.start, paragraph.end);
  return canonicalText(quote).length === paragraph.end - paragraph.start ? [{ start: paragraph.start, end: paragraph.end, quote }] : [];
}

export function resolveParagraphLines(paragraph: ReaderParagraph, measured?: readonly ParagraphLine[]): ParagraphLine[] {
  if (measured && isValidParagraphLines(measured, paragraph)) return [...measured];
  return fallbackParagraphLines(paragraph);
}

export function measureLinesFromTextNodes(nodes: readonly MeasuredTextNode[], paragraph: ReaderParagraph): ParagraphLine[] {
  if (paragraph.end <= paragraph.start) return [];
  const expectedCanonical = canonicalText(paragraph.quote);
  if (!expectedCanonical || paragraph.end - paragraph.start !== expectedCanonical.length) {
    return fallbackParagraphLines(paragraph);
  }
  let collectedCanonical = "";
  for (const node of nodes) collectedCanonical += canonicalText(node.data);
  if (collectedCanonical !== expectedCanonical) {
    return fallbackParagraphLines(paragraph);
  }

  const visualLines: Array<{ start: number; end: number; band: LineBand }> = [];
  let canonicalOffset = paragraph.start;
  let pendingStart: number | null = null;

  function appendVisualSpan(start: number, end: number, band: LineBand) {
    const spanStart = pendingStart ?? start;
    pendingStart = null;
    const last = visualLines[visualLines.length - 1];
    if (last && isSameLineBand(last.band, band)) {
      last.end = end;
      last.band = unionBand([last.band, band]);
    } else {
      visualLines.push({ start: spanStart, end, band });
    }
  }

  function appendUnmeasured(start: number, end: number) {
    const last = visualLines[visualLines.length - 1];
    if (last) last.end = end;
    else if (pendingStart === null) pendingStart = start;
  }

  for (const node of nodes) {
    const segments: Segment[] = [];
    let utf16 = 0;
    for (const cluster of splitGraphemes(node.data)) {
      const width = canonicalText(cluster).length;
      if (width > 0) {
        segments.push({
          utf16Start: utf16,
          utf16End: utf16 + cluster.length,
          canonStart: canonicalOffset,
          canonEnd: canonicalOffset + width,
        });
        canonicalOffset += width;
      }
      utf16 += cluster.length;
    }
    if (segments.length === 0) continue;

    const firstSegment = segments[0]!;
    const lastSegment = segments[segments.length - 1]!;
    const wholeUsable = pickUsableRects(node.measureRects(firstSegment.utf16Start, lastSegment.utf16End));
    if (wholeUsable.length > 0 && wholeUsable.every(rect => isSameLineBand(wholeUsable[0]!, rect))) {
      appendVisualSpan(firstSegment.canonStart, lastSegment.canonEnd, unionBand(wholeUsable));
      continue;
    }

    const cache = new Map<number, LineBand | null>();
    const measureSegment = (index: number): LineBand | null => {
      if (cache.has(index)) return cache.get(index)!;
      const segment = segments[index]!;
      const band = pickPrimaryBand(node.measureRects(segment.utf16Start, segment.utf16End));
      cache.set(index, band);
      return band;
    };

    let i = 0;
    while (i < segments.length) {
      const band = measureSegment(i);
      if (!band) {
        appendUnmeasured(segments[i]!.canonStart, segments[i]!.canonEnd);
        i++;
        continue;
      }
      const endIndex = segments.length - 1;
      const endBand = measureSegment(endIndex);
      if (endBand && isSameLineBand(band, endBand)) {
        appendVisualSpan(segments[i]!.canonStart, segments[endIndex]!.canonEnd, unionBand([band, endBand]));
        break;
      }

      let lo = i;
      let hi = endIndex;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        let probe = mid;
        let probeBand = measureSegment(probe);
        if (!probeBand) {
          let found = -1;
          for (let right = mid + 1; right < hi; right++) {
            if (measureSegment(right)) {
              found = right;
              break;
            }
          }
          if (found < 0) {
            for (let left = mid - 1; left > lo; left--) {
              if (measureSegment(left)) {
                found = left;
                break;
              }
            }
          }
          if (found < 0) {
            lo = hi - 1;
            break;
          }
          probe = found;
          probeBand = measureSegment(probe)!;
        }
        if (isSameLineBand(band, probeBand)) lo = probe;
        else hi = probe;
      }
      appendVisualSpan(segments[i]!.canonStart, segments[lo]!.canonEnd, band);
      i = lo + 1;
    }
  }

  if (visualLines.length === 0) return fallbackParagraphLines(paragraph);
  const lines = visualLines.map(line => ({
    start: line.start,
    end: line.end,
    quote: quoteBetween([paragraph], line.start, line.end),
  }));
  return isValidParagraphLines(lines, paragraph) ? lines : fallbackParagraphLines(paragraph);
}

function collectTextNodes(root: Node, output: Text[]) {
  for (let child = root.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === 3) output.push(child as Text);
    else collectTextNodes(child, output);
  }
}

export function measureParagraphLines(element: Element | null, paragraph: ReaderParagraph): ParagraphLine[] {
  if (paragraph.end <= paragraph.start) return [];
  const doc = element?.ownerDocument;
  if (!element || !doc || typeof doc.createRange !== "function") {
    return fallbackParagraphLines(paragraph);
  }
  const textNodes: Text[] = [];
  collectTextNodes(element, textNodes);
  if (textNodes.length === 0) return fallbackParagraphLines(paragraph);
  const range = doc.createRange();
  const measuredNodes: MeasuredTextNode[] = textNodes.map(textNode => ({
    data: textNode.data,
    measureRects(start, end) {
      range.setStart(textNode, start);
      range.setEnd(textNode, end);
      return Array.from(range.getClientRects(), rect => ({
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }));
    },
  }));
  return measureLinesFromTextNodes(measuredNodes, paragraph);
}

export function mergeSelectedLines(paragraph: ReaderParagraph, lines: readonly ParagraphLine[], selected: ReadonlySet<number>): TokenRange[] {
  const chosen = [...selected]
    .filter(index => Number.isInteger(index) && index >= 0 && index < lines.length)
    .sort((a, b) => a - b)
    .map(index => lines[index]!)
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const line of chosen) {
    if (line.end <= line.start) continue;
    const previous = merged[merged.length - 1];
    if (previous && line.start <= previous.end) {
      if (line.end > previous.end) previous.end = line.end;
    } else {
      merged.push({ start: line.start, end: line.end });
    }
  }
  return merged.map(({ start, end }) => ({ start, end, quote: quoteBetween([paragraph], start, end) })).filter(range => range.end > range.start && canonicalText(range.quote).length === range.end - range.start);
}

export function createChooserState(lines: readonly ParagraphLine[]): ChooserState {
  if (lines.length === 1) {
    return {
      kind: "chars",
      line: lines[0]!,
      lineIndex: 0,
      selectedChars: new Set(),
      returnLines: null,
    };
  }
  return {
    kind: "lines",
    selectedLines: new Set(),
  };
}

export function toggleLineChoice(state: ChooserState, lineIndex: number, lineCount: number): ChooserState {
  if (state.kind !== "lines" || lineIndex < 0 || lineIndex >= lineCount) return state;
  const next = new Set(state.selectedLines);
  if (next.has(lineIndex)) next.delete(lineIndex);
  else next.add(lineIndex);
  return { kind: "lines", selectedLines: next };
}

export function refineLineChoice(state: ChooserState, lines: readonly ParagraphLine[], lineIndex: number): ChooserState {
  if (state.kind !== "lines" || lineIndex < 0 || lineIndex >= lines.length) return state;
  return {
    kind: "chars",
    line: lines[lineIndex]!,
    lineIndex,
    selectedChars: new Set(),
    returnLines: state.selectedLines,
  };
}

export function toggleCharChoice(state: ChooserState, charIndex: number, charCount: number): ChooserState {
  if (state.kind !== "chars" || charIndex < 0 || charIndex >= charCount) return state;
  const next = new Set(state.selectedChars);
  if (next.has(charIndex)) next.delete(charIndex);
  else next.add(charIndex);
  return { ...state, selectedChars: next };
}

export function returnToLineChoices(state: ChooserState): ChooserState {
  if (state.kind !== "chars" || state.returnLines === null) return state;
  return { kind: "lines", selectedLines: state.returnLines };
}

export function chooserLeftAction(state: ChooserState): ChooserLeftAction {
  return state.kind === "chars" && state.returnLines !== null ? "back" : "close";
}

export function chooserSubmit(state: ChooserState, paragraph: ReaderParagraph, lines: readonly ParagraphLine[], charTokens?: readonly Token[]): ChooserSubmit {
  if (state.kind === "lines") {
    if (state.selectedLines.size === 0) return { kind: "paragraph" };
    const ranges = mergeSelectedLines(paragraph, lines, state.selectedLines);
    return ranges.length > 0 ? { kind: "ranges", ranges } : { kind: "disabled" };
  }
  if (state.selectedChars.size === 0) {
    return state.returnLines === null ? { kind: "paragraph" } : { kind: "disabled" };
  }
  const tokens = charTokens ? [...charTokens] : tokenizeGraphemes(state.line.quote, state.line.start);
  const ranges = tokenRanges(state.line.quote, tokens, state.selectedChars);
  return ranges.length > 0 ? { kind: "ranges", ranges } : { kind: "disabled" };
}
