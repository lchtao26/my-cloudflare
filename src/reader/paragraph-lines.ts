import type { ReaderParagraph } from "./data.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { quoteBetween } from "./quote-slice.ts";
import { tokenRanges, tokenizeGraphemes, type Token, type TokenRange } from "./tokenize.ts";

export type ParagraphLine = TokenRange;

export type ParagraphSentence = TokenRange;

export type LinesSnapshot = {
  kind: "lines";
  selectedLines: ReadonlySet<number>;
  focusIndex: number;
};

export type SentencesSnapshot = {
  kind: "sentences";
  line: ParagraphLine;
  lineIndex: number;
  sentences: readonly ParagraphSentence[];
  selectedSentences: ReadonlySet<number>;
  focusIndex: number;
  parent: LinesSnapshot | null;
};

export type ChooserState =
  | {
      kind: "lines";
      selectedLines: ReadonlySet<number>;
    }
  | {
      kind: "sentences";
      line: ParagraphLine;
      lineIndex: number;
      sentences: readonly ParagraphSentence[];
      selectedSentences: ReadonlySet<number>;
      parent: LinesSnapshot | null;
    }
  | {
      kind: "chars";
      target: ParagraphSentence;
      selectedChars: ReadonlySet<number>;
      parent: LinesSnapshot | SentencesSnapshot | null;
    };

export type ChooserSubmit = { kind: "paragraph" } | { kind: "ranges"; ranges: TokenRange[] } | { kind: "disabled" };

export type ChooserLeftAction = "close" | "back";

export type OriginalMatchScope = "paragraph" | "lines" | "sentences";

export type OriginalMatchUnit = TokenRange & { lineIndex: number };

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const CJK_BREAKS = new Set(["。", "！", "？", "；", "…"]);
const ASCII_BREAKS = new Set(["!", "?", ";"]);
const HARD_CLOSERS = new Set(["”", "’", "」", "』", "】", "》", "）", "〉", "〕", "〗", "〞", "〟", ")", "]", "}"]);
const QUOTE_CLOSERS = new Set(["”", "’", "」", "』", "〞", "〟"]);
const ABBREVIATIONS = new Set(["mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "fig", "no", "vol", "ch", "eq", "sec", "ref", "inc", "ltd", "corp", "co", "jan", "feb", "mar", "apr", "aug", "sep", "sept", "oct", "nov", "dec", "al", "cf", "ph.d"]);
const DOTTED_ABBREVIATION = /(?:^|[\s([{"'“‘（【「])(?:[A-Za-z]\.){2,}$/;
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

function isBreakMark(ch: string): boolean {
  return ch === "." || CJK_BREAKS.has(ch) || ASCII_BREAKS.has(ch);
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

function isApostrophe(quote: string, index: number): boolean {
  return quote[index] === "'" && isWordChar(quote[index - 1]) && isWordChar(quote[index + 1]);
}

function countDots(quote: string, index: number): number {
  let count = 0;
  while (index + count < quote.length && quote[index + count] === ".") count += 1;
  return count;
}

function extendBreaks(quote: string, index: number): number {
  let cursor = index;
  while (cursor < quote.length) {
    const ch = quote[cursor]!;
    if (CJK_BREAKS.has(ch) || ASCII_BREAKS.has(ch)) {
      cursor += 1;
      continue;
    }
    if (ch === ".") {
      const dots = countDots(quote, cursor);
      if (dots === 2) break;
      cursor += dots;
      continue;
    }
    break;
  }
  return cursor;
}

function isLineLeadingNumber(quote: string, dotIndex: number): boolean {
  let cursor = 0;
  while (cursor < dotIndex && /\s/.test(quote[cursor]!)) cursor += 1;
  if (cursor >= dotIndex) return false;
  for (let index = cursor; index < dotIndex; index += 1) {
    const ch = quote[index]!;
    if (ch < "0" || ch > "9") return false;
  }
  return true;
}

function isAbbreviation(quote: string, dotIndex: number): boolean {
  let start = dotIndex;
  while (start > 0 && /[A-Za-z.]/.test(quote[start - 1]!)) start -= 1;
  return ABBREVIATIONS.has(quote.slice(start, dotIndex).toLowerCase());
}

function isDottedAbbreviation(quote: string, dotIndex: number): boolean {
  return DOTTED_ABBREVIATION.test(quote.slice(0, dotIndex + 1));
}

function isInitial(quote: string, dotIndex: number): boolean {
  const letter = quote[dotIndex - 1];
  if (letter === undefined || !/[A-Z]/.test(letter)) return false;
  const before = quote[dotIndex - 2];
  if (before !== undefined && /[A-Za-z0-9]/.test(before)) return false;
  let cursor = dotIndex + 1;
  if (cursor >= quote.length || !/\s/.test(quote[cursor]!)) return false;
  while (cursor < quote.length && /\s/.test(quote[cursor]!)) cursor += 1;
  const next = quote[cursor];
  return next !== undefined && /[A-Z]/.test(next);
}

function breakClusterAt(quote: string, index: number): { end: number; kind: "cjk" | "ascii" | "dot" | "ellipsis" } | null {
  const ch = quote[index]!;
  if (ch === ".") {
    if (index > 0 && quote[index - 1] === ".") return null;
    const dots = countDots(quote, index);
    if (dots === 2) return null;
    if (dots >= 3) return { end: extendBreaks(quote, index + dots), kind: "ellipsis" };
    if (isLineLeadingNumber(quote, index) || isAbbreviation(quote, index) || isDottedAbbreviation(quote, index) || isInitial(quote, index)) return null;
    return { end: extendBreaks(quote, index + 1), kind: "dot" };
  }
  if (CJK_BREAKS.has(ch)) return { end: extendBreaks(quote, index + 1), kind: "cjk" };
  if (ASCII_BREAKS.has(ch)) return { end: extendBreaks(quote, index + 1), kind: "ascii" };
  return null;
}

function attachClosers(quote: string, index: number, doubleOpen: boolean, singleOpen: boolean): { end: number; doubleOpen: boolean; singleOpen: boolean; consumedQuote: boolean } {
  let consumedQuote = false;
  while (index < quote.length) {
    const ch = quote[index]!;
    if (HARD_CLOSERS.has(ch)) {
      if (QUOTE_CLOSERS.has(ch)) consumedQuote = true;
      index += 1;
      continue;
    }
    if (ch === '"') {
      if (!doubleOpen) break;
      doubleOpen = false;
      consumedQuote = true;
      index += 1;
      continue;
    }
    if (ch === "'") {
      if (isApostrophe(quote, index) || !singleOpen) break;
      singleOpen = false;
      consumedQuote = true;
      index += 1;
      continue;
    }
    break;
  }
  return { end: index, doubleOpen, singleOpen, consumedQuote };
}

function hasPriorContent(quote: string, start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    const ch = quote[index]!;
    if (/\s/.test(ch) || isBreakMark(ch)) continue;
    return true;
  }
  return false;
}

function hasNonWhitespace(quote: string, index: number): boolean {
  for (let cursor = index; cursor < quote.length; cursor += 1) if (!/\s/.test(quote[cursor]!)) return true;
  return false;
}

function clusterHasCjk(quote: string, start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) if (CJK_BREAKS.has(quote[index]!)) return true;
  return false;
}

function isOpeningQuote(quote: string, index: number, doubleOpen: boolean, singleOpen: boolean): boolean {
  const ch = quote[index]!;
  if (ch === "“" || ch === "‘" || ch === "「" || ch === "『" || ch === "〝") return true;
  if (ch === '"' && !doubleOpen) return true;
  return ch === "'" && !singleOpen && !isApostrophe(quote, index);
}

function boundaryAllows(quote: string, end: number, kind: "cjk" | "dot" | "ascii" | "ellipsis", consumedQuote: boolean, doubleOpen: boolean, singleOpen: boolean): boolean {
  if (kind === "cjk") return true;
  if (end >= quote.length) return true;
  const next = quote[end]!;
  if (/\s/.test(next) || next.charCodeAt(0) >= 0x2000) return true;
  return kind === "dot" && consumedQuote && isOpeningQuote(quote, end, doubleOpen, singleOpen);
}

function sentenceBreaks(quote: string): number[] {
  const breaks: number[] = [];
  let sentenceStart = 0;
  let doubleOpen = false;
  let singleOpen = false;
  let index = 0;
  while (index < quote.length) {
    const ch = quote[index]!;
    const next = quote[index + 1];
    if (ch >= "\uD800" && ch <= "\uDBFF" && next !== undefined && next >= "\uDC00" && next <= "\uDFFF") {
      index += 2;
      continue;
    }
    const cluster = breakClusterAt(quote, index);
    if (cluster) {
      const attached = attachClosers(quote, cluster.end, doubleOpen, singleOpen);
      const kind = clusterHasCjk(quote, index, cluster.end) ? "cjk" : cluster.kind;
      if (hasPriorContent(quote, sentenceStart, index) && boundaryAllows(quote, attached.end, kind, attached.consumedQuote, attached.doubleOpen, attached.singleOpen) && hasNonWhitespace(quote, attached.end)) {
        breaks.push(attached.end);
        sentenceStart = attached.end;
        doubleOpen = attached.doubleOpen;
        singleOpen = attached.singleOpen;
        index = attached.end;
        continue;
      }
    }
    if (ch === '"') doubleOpen = !doubleOpen;
    else if (ch === "'" && !isApostrophe(quote, index)) singleOpen = !singleOpen;
    index += 1;
  }
  return breaks;
}

function trimmedRange(text: string, from: number, to: number): { from: number; to: number } | null {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(text[start]!)) start += 1;
  while (end > start && /\s/.test(text[end - 1]!)) end -= 1;
  return start < end ? { from: start, to: end } : null;
}

function validSentences(sentences: readonly ParagraphSentence[], line: ParagraphLine): boolean {
  if (sentences.length < 2) return false;
  let expected = line.start;
  for (const sentence of sentences) {
    if (sentence.start !== expected || sentence.end <= sentence.start || /^\s|\s$/.test(sentence.quote)) return false;
    const clean = canonicalText(sentence.quote);
    if (clean.length !== sentence.end - sentence.start || LONE_SURROGATE.test(clean)) return false;
    expected = sentence.end;
  }
  return expected === line.end;
}

export function resolveLineSentences(line: ParagraphLine): ParagraphSentence[] {
  if (line.end <= line.start) return [];
  const quote = line.quote;
  const breaks = sentenceBreaks(quote);
  if (breaks.length === 0) return [line];
  const bounds = [0, ...breaks, quote.length];
  const sentences: ParagraphSentence[] = [];
  let canonical = line.start;
  let cursor = 0;
  for (let index = 0; index < bounds.length - 1; index += 1) {
    const range = trimmedRange(quote, bounds[index]!, bounds[index + 1]!);
    if (!range) return [line];
    while (cursor < range.from) {
      if (!/\s/.test(quote[cursor]!)) canonical += 1;
      cursor += 1;
    }
    const sentenceQuote = quote.slice(range.from, range.to);
    const start = canonical;
    canonical += canonicalText(sentenceQuote).length;
    cursor = range.to;
    sentences.push({ start, end: canonical, quote: sentenceQuote });
  }
  return validSentences(sentences, line) ? sentences : [line];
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
  if (lines.length !== 1) return { kind: "lines", selectedLines: new Set() };
  const line = lines[0]!;
  const sentences = resolveLineSentences(line);
  if (sentences.length > 1) {
    return {
      kind: "sentences",
      line,
      lineIndex: 0,
      sentences,
      selectedSentences: new Set(),
      parent: null,
    };
  }
  return {
    kind: "chars",
    target: sentences[0] ?? line,
    selectedChars: new Set(),
    parent: null,
  };
}

export function toggleLineChoice(state: ChooserState, lineIndex: number, lineCount: number): ChooserState {
  if (state.kind !== "lines" || lineIndex < 0 || lineIndex >= lineCount) return state;
  const next = new Set(state.selectedLines);
  if (next.has(lineIndex)) next.delete(lineIndex);
  else next.add(lineIndex);
  return { kind: "lines", selectedLines: next };
}

export function toggleSentenceChoice(state: ChooserState, sentenceIndex: number): ChooserState {
  if (state.kind !== "sentences" || sentenceIndex < 0 || sentenceIndex >= state.sentences.length) return state;
  const next = new Set(state.selectedSentences);
  if (next.has(sentenceIndex)) next.delete(sentenceIndex);
  else next.add(sentenceIndex);
  return { ...state, selectedSentences: next };
}

export function toggleCharChoice(state: ChooserState, charIndex: number, charCount: number): ChooserState {
  if (state.kind !== "chars" || charIndex < 0 || charIndex >= charCount) return state;
  const next = new Set(state.selectedChars);
  if (next.has(charIndex)) next.delete(charIndex);
  else next.add(charIndex);
  return { ...state, selectedChars: next };
}

export function refineLineChoice(state: ChooserState, lines: readonly ParagraphLine[], lineIndex: number): ChooserState {
  if (state.kind !== "lines" || lineIndex < 0 || lineIndex >= lines.length) return state;
  const line = lines[lineIndex]!;
  const parent: LinesSnapshot = { kind: "lines", selectedLines: state.selectedLines, focusIndex: lineIndex };
  const sentences = resolveLineSentences(line);
  if (sentences.length > 1) {
    return {
      kind: "sentences",
      line,
      lineIndex,
      sentences,
      selectedSentences: new Set(),
      parent,
    };
  }
  return {
    kind: "chars",
    target: sentences[0] ?? line,
    selectedChars: new Set(),
    parent,
  };
}

export function refineSentenceChoice(state: ChooserState, sentenceIndex: number): ChooserState {
  if (state.kind !== "sentences" || sentenceIndex < 0 || sentenceIndex >= state.sentences.length) return state;
  const parent: SentencesSnapshot = {
    kind: "sentences",
    line: state.line,
    lineIndex: state.lineIndex,
    sentences: state.sentences,
    selectedSentences: state.selectedSentences,
    focusIndex: sentenceIndex,
    parent: state.parent,
  };
  return {
    kind: "chars",
    target: state.sentences[sentenceIndex]!,
    selectedChars: new Set(),
    parent,
  };
}

export function returnToParentChoice(state: ChooserState): ChooserState {
  if (state.kind === "lines" || state.parent === null) return state;
  const parent = state.parent;
  if (parent.kind === "lines") return { kind: "lines", selectedLines: parent.selectedLines };
  return {
    kind: "sentences",
    line: parent.line,
    lineIndex: parent.lineIndex,
    sentences: parent.sentences,
    selectedSentences: parent.selectedSentences,
    parent: parent.parent,
  };
}

export function chooserReturnFocusIndex(state: ChooserState): number | null {
  if (state.kind === "lines" || state.parent === null) return null;
  return state.parent.focusIndex;
}

export function chooserLeftAction(state: ChooserState): ChooserLeftAction {
  return state.kind !== "lines" && state.parent !== null ? "back" : "close";
}

export function chooserCanShowOriginal(state: ChooserState): state is Extract<ChooserState, { kind: "lines" | "sentences" }> {
  return state.kind === "lines" || state.kind === "sentences";
}

export function chooserOriginalScope(state: ChooserState, submit: ChooserSubmit): OriginalMatchScope | null {
  if (!chooserCanShowOriginal(state) || submit.kind === "disabled") return null;
  if (submit.kind === "paragraph") return "paragraph";
  return state.kind;
}

export function resolveOriginalUnits(paragraph: ReaderParagraph, scope: "lines" | "sentences"): OriginalMatchUnit[] {
  const lines = resolveParagraphLines(paragraph);
  if (scope === "lines" && lines.length > 1) return lines.map((line, lineIndex) => ({ ...line, lineIndex }));
  return lines.flatMap((line, lineIndex) => resolveLineSentences(line).map(sentence => ({ ...sentence, lineIndex })));
}

export function formatMatchedOriginalUnits(paragraph: ReaderParagraph, units: readonly OriginalMatchUnit[], indices: readonly number[]): string {
  const chosen = [...new Set(indices)].filter(index => Number.isInteger(index) && index >= 0 && index < units.length).sort((a, b) => a - b);
  if (chosen.length === 0) return "";
  const groups: number[][] = [];
  for (const index of chosen) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    if (group && previous !== undefined && index === previous + 1 && units[index]!.lineIndex === units[previous]!.lineIndex) group.push(index);
    else groups.push([index]);
  }
  return groups.flatMap(group => mergeSelectedLines(paragraph, units, new Set(group)).map(range => range.quote)).join("\n");
}

export function chooserSubmit(state: ChooserState, paragraph: ReaderParagraph, lines: readonly ParagraphLine[], charTokens?: readonly Token[]): ChooserSubmit {
  if (state.kind === "lines") {
    if (state.selectedLines.size === 0) return { kind: "paragraph" };
    const ranges = mergeSelectedLines(paragraph, lines, state.selectedLines);
    return ranges.length > 0 ? { kind: "ranges", ranges } : { kind: "disabled" };
  }
  if (state.kind === "sentences") {
    if (state.selectedSentences.size === 0) return state.parent === null ? { kind: "paragraph" } : { kind: "disabled" };
    const ranges = mergeSelectedLines(paragraph, state.sentences, state.selectedSentences);
    return ranges.length > 0 ? { kind: "ranges", ranges } : { kind: "disabled" };
  }
  if (state.selectedChars.size === 0) return state.parent === null ? { kind: "paragraph" } : { kind: "disabled" };
  const tokens = charTokens ? [...charTokens] : tokenizeGraphemes(state.target.quote, state.target.start);
  const ranges = tokenRanges(state.target.quote, tokens, state.selectedChars);
  return ranges.length > 0 ? { kind: "ranges", ranges } : { kind: "disabled" };
}
