import type { ReaderField, ReaderParagraph } from "./data.ts";

export type ReadingMode = "translation" | "original" | "bilingual";

export function readMode(code: string): ReadingMode {
  try {
    const saved = localStorage.getItem(`read-view:${code}`);
    if (saved === "original" || saved === "bilingual") return saved;
  } catch {}
  return "translation";
}

export function rememberMode(code: string, mode: ReadingMode) {
  try {
    localStorage.setItem(`read-view:${code}`, mode);
  } catch {}
}

export function modeForHighlight(mode: ReadingMode, field: string): ReadingMode {
  if (mode === "bilingual") return mode;
  return field === "original" || field === "translation" ? field : mode;
}

export type ParagraphSource = {
  field: ReaderField;
  lang?: string;
  paragraphs: ReaderParagraph[];
};

type ReadingRow = Omit<ParagraphSource, "paragraphs"> & { paragraph: ReaderParagraph; parts: ReaderParagraph["parts"]; index: number };

export function readingRows(body: ParagraphSource, original?: ParagraphSource): ReadingRow[] {
  const rows: ReadingRow[] = [];
  const count = Math.max(body.paragraphs.length, original ? original.paragraphs.length : 0);
  for (let index = 0; index < count; index++) {
    const source = original && original.paragraphs[index];
    const paragraph = body.paragraphs[index];
    if (original && source) rows.push({ field: original.field, lang: original.lang, paragraph: source, parts: source.parts, index });
    if (!paragraph) continue;
    // Keep the source paragraph intact for Zen and highlight offsets.
    let parts = paragraph.parts;
    if (source && parts.some(part => "image" in part)) {
      parts = parts.filter(part => !("image" in part) || !source.parts.some(other => "image" in other && other.image === part.image));
      if (!parts.some(part => "image" in part || part.text.trim() || part.markdown?.length)) continue;
    }
    rows.push({ field: body.field, lang: body.lang, paragraph, parts, index });
  }
  return rows;
}
