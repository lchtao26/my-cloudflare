import { formatText } from "../format-text.ts";
import type { ReaderParagraph } from "../reader/data.ts";
import { explanationMarkdown, type MarkdownNode } from "../reader/explanation-markdown.ts";
import { canonicalText } from "../reader/highlight-anchor.ts";
import { READ_ASSET_PREFIX } from "./assets.ts";
import { externalUrl, HTML_IMG, IMAGE_TAG, NOTION_PAGE_ID, type Excerpt } from "./content.ts";

function einkParagraphTexts(translation: string, pageId: string): string[] {
  // Existing translations contain literal <br /> separators. Interpret only
  // attribute-free line breaks, Notion file images, and http(s) <img> tags;
  // all other markup remains escaped text.
  // Captions are not displayed, so exclude them before processing quotes and paragraphs.
  const withoutCaptions = translation.replace(IMAGE_TAG, (match, blockId: string, fileId: string) => {
    if (!NOTION_PAGE_ID.test(pageId) || !NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) return match;
    return match.replace(/>[\s\S]*<\/image>$/i, "></image>");
  });
  const text = withoutCaptions
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .trim();
  const paragraphs: string[] = [];
  let lines: string[] = [];
  let fence: { character: string; length: number } | null = null;
  for (const line of text.split("\n")) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      const run = marker[1]!;
      if (!fence) fence = { character: run[0]!, length: run.length };
      else if (run[0] === fence.character && run.length >= fence.length && /^\s*$/.test(line.slice(marker[0].length))) fence = null;
    }
    if (!fence && !marker && !line.trim()) {
      if (lines.length) paragraphs.push(lines.join("\n"));
      lines = [];
    } else lines.push(line);
  }
  if (lines.length) paragraphs.push(lines.join("\n"));
  return paragraphs;
}

function readerParagraphs(translation: string, pageId: string, imageBaseUrl: string): ReaderParagraph[] {
  if (!translation) return [];
  let start = 0;
  return einkParagraphTexts(translation, pageId).map(paragraph => {
    const replacements: Array<{ index: number; length: number; image: string }> = [];
    for (const match of paragraph.matchAll(IMAGE_TAG)) {
      const blockId = match[1];
      const fileId = match[2];
      if (!NOTION_PAGE_ID.test(pageId) || !NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) continue;
      // Caption text inside <image>...</image> is ignored; only the file reference is used.
      replacements.push({
        index: match.index ?? 0,
        length: match[0].length,
        image: `${imageBaseUrl}/${pageId}/${blockId}`,
      });
    }
    for (const match of paragraph.matchAll(HTML_IMG)) {
      const href = externalUrl(match[1] || match[2]);
      if (!href) continue;
      replacements.push({
        index: match.index ?? 0,
        length: match[0].length,
        image: href,
      });
    }
    replacements.sort((a, b) => a.index - b.index);

    const parts: ReaderParagraph["parts"] = [];
    let offset = 0;
    for (const replacement of replacements) {
      if (replacement.index < offset) continue;
      parts.push({ text: paragraph.slice(offset, replacement.index) }, { image: replacement.image });
      offset = replacement.index + replacement.length;
    }
    parts.push({ text: paragraph.slice(offset) });
    function plain(nodes: MarkdownNode[]): string {
      return nodes.map(node => (node.type === "text" ? node.text : node.tag === "br" ? "\n" : plain(node.children))).join("");
    }
    function formatNodes(nodes: MarkdownNode[], code = false): void {
      for (const node of nodes) {
        if (node.type === "text") {
          if (!code) node.text = formatText(node.text);
        } else formatNodes(node.children, code || node.tag === "code" || node.tag === "pre");
      }
    }
    for (const part of parts)
      if ("text" in part) {
        part.markdown = explanationMarkdown(part.text, true);
        formatNodes(part.markdown);
        part.text = plain(part.markdown);
      }
    const quote = parts.map(part => ("text" in part ? part.text : "")).join("");
    const end = start + canonicalText(quote).length;
    const result = { parts, quote, start, end };
    start = end;
    return result;
  });
}

function preserveReaderText(part: Extract<ReaderParagraph["parts"][number], { text: string }>, original: string): boolean {
  if (part.text === original) return true;
  if (canonicalText(part.text) !== canonicalText(original)) return false;
  const paragraph = part.markdown?.[0];
  if (part.markdown?.length !== 1 || paragraph?.type !== "element" || paragraph.tag !== "p") return false;

  // Pangu formats text nodes separately. Keep its original spacing around the new anchor.
  const positions = Array.from(original.matchAll(/\S/g), match => match.index);
  const children: MarkdownNode[] = [];
  let offset = 0;
  let cursor = 0;
  for (const node of paragraph.children) {
    const label = node.type === "text" ? node : node.tag === "a" && node.href && node.children.length === 1 ? node.children[0] : undefined;
    if (label?.type !== "text") return false;
    const length = canonicalText(label.text).length;
    if (!length) continue;
    const start = positions[offset]!;
    offset += length;
    const end = positions[offset - 1]! + 1;
    if (node.type === "text") children.push({ type: "text", text: original.slice(cursor, end) });
    else {
      if (cursor < start) children.push({ type: "text", text: original.slice(cursor, start) });
      children.push({ ...node, children: [{ type: "text", text: original.slice(start, end) }] });
    }
    cursor = end;
  }
  if (cursor < original.length) children.push({ type: "text", text: original.slice(cursor) });
  paragraph.children = children;
  part.text = original;
  return true;
}

export function articleParagraphs(pageId: string, text: string, markdown?: string) {
  const plain = readerParagraphs(text, pageId, READ_ASSET_PREFIX);
  if (!markdown || markdown === text) return plain;
  const linked = readerParagraphs(markdown, pageId, READ_ASSET_PREFIX);
  if (linked.length !== plain.length) return plain;
  // A run inside code or an existing Markdown link may be parsed as literal Markdown.
  return plain.map((paragraph, index) => {
    const candidate = linked[index]!;
    const sameParts =
      paragraph.parts.length === candidate.parts.length &&
      paragraph.parts.every((part, partIndex) => {
        const other = candidate.parts[partIndex]!;
        return "image" in part ? "image" in other && other.image === part.image : "text" in other && preserveReaderText(other, part.text);
      });
    return sameParts ? { ...paragraph, parts: candidate.parts } : paragraph;
  });
}

function fieldSource(excerpt: Excerpt, field: string) {
  return field === "translation" ? (!excerpt.chinese ? excerpt.body : "") : field === "original" ? (excerpt.chinese ? excerpt.body : excerpt.originalBody || "") : field === "terms" ? excerpt.terms : "";
}

export function fieldParagraphs(excerpt: Excerpt, field: string) {
  return readerParagraphs(fieldSource(excerpt, field), excerpt.id, "");
}

export function bodyText(excerpt: Excerpt, field: string): string | null {
  const paragraphs = fieldParagraphs(excerpt, field);
  return paragraphs.length ? canonicalText(paragraphs.map(({ quote }) => quote).join("")) : null;
}

export function explainContext(excerpt: Excerpt, field: string, ranges: Array<{ start: number; end: number }>, mode: "paragraph" | "around") {
  const start = ranges[0]!.start;
  const paragraphs = fieldParagraphs(excerpt, field).filter(paragraph => paragraph.end > paragraph.start);
  const index = paragraphs.findIndex(paragraph => paragraph.start <= start && start < paragraph.end);
  if (index < 0) return "";
  const chosen = mode === "paragraph" ? paragraphs.slice(Math.max(0, index - 1), index + 2) : [paragraphs[index - 1], paragraphs[index + 1]].filter((paragraph): paragraph is ReaderParagraph => paragraph !== undefined);
  return chosen
    .map(paragraph => paragraph.quote.trim())
    .filter(Boolean)
    .join("\n\n");
}
