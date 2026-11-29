import type { ReaderParagraph } from "./data.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { quoteBetween } from "./quote-slice.ts";
import { tokenRanges, tokenizeGraphemes, type Token, type TokenRange } from "./tokenize.ts";

export type ParagraphLine = TokenRange;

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

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const LINE_BREAK = /\r\n?|\n/;
const BLOCK_TAGS = new Set(["blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ol", "p", "pre", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul"]);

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

function linesFromSpans(paragraph: ReaderParagraph, spans: ReadonlyArray<{ start: number; end: number }>): ParagraphLine[] | null {
  const lines = spans.map(span => ({ start: span.start, end: span.end, quote: quoteBetween([paragraph], span.start, span.end) }));
  return isValidParagraphLines(lines, paragraph) ? lines : null;
}

function explicitParagraphLines(paragraph: ReaderParagraph): ParagraphLine[] {
  if (paragraph.end <= paragraph.start) return [];
  const spans: Array<{ start: number; end: number }> = [];
  let cursor = paragraph.start;
  for (const chunk of paragraph.quote.split(LINE_BREAK)) {
    const width = canonicalText(chunk).length;
    if (width === 0) continue;
    const start = cursor;
    cursor += width;
    spans.push({ start, end: cursor });
  }
  const lines = linesFromSpans(paragraph, spans);
  if (lines) return lines;
  const quote = quoteBetween([paragraph], paragraph.start, paragraph.end);
  return canonicalText(quote).length === paragraph.end - paragraph.start ? [{ start: paragraph.start, end: paragraph.end, quote }] : [];
}

/** Group by explicit breaks and Markdown blocks. Viewport wrapping stays inside each item. */
export function resolveParagraphLines(paragraph: ReaderParagraph): ParagraphLine[] {
  if (paragraph.end <= paragraph.start) return [];
  const structured = structuredParagraphLines(paragraph);
  return structured ?? explicitParagraphLines(paragraph);
}

function structuredParagraphLines(paragraph: ReaderParagraph): ParagraphLine[] | null {
  const spans: Array<{ start: number; end: number }> = [];
  let cursor = paragraph.start;
  let openStart: number | null = null;

  function flush() {
    if (openStart !== null && cursor > openStart) spans.push({ start: openStart, end: cursor });
    openStart = null;
  }

  function appendText(text: string) {
    const pieces = text.split(LINE_BREAK);
    for (let index = 0; index < pieces.length; index++) {
      if (index > 0) flush();
      const width = canonicalText(pieces[index]!).length;
      if (width === 0) continue;
      if (openStart === null) openStart = cursor;
      cursor += width;
    }
  }

  function walk(nodes: readonly MarkdownNode[]) {
    for (const node of nodes) {
      if (node.type === "text") {
        appendText(node.text);
        continue;
      }
      if (node.tag === "br" || node.tag === "hr" || node.tag === "img") {
        flush();
        continue;
      }
      if (BLOCK_TAGS.has(node.tag)) flush();
      if (node.children.length > 0) walk(node.children);
      if (BLOCK_TAGS.has(node.tag)) flush();
    }
  }

  for (const part of paragraph.parts) {
    if ("image" in part) {
      flush();
      continue;
    }
    if (part.markdown && part.markdown.length > 0) walk(part.markdown);
    else appendText(part.text);
  }
  flush();
  if (cursor !== paragraph.end) return null;
  return linesFromSpans(paragraph, spans);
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
