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

type ReadingRow = Omit<ParagraphSource, "paragraphs"> & { paragraph: ReaderParagraph; index: number };

export function readingRows(body: ParagraphSource, original?: ParagraphSource): ReadingRow[] {
  const rows: ReadingRow[] = [];
  const count = Math.max(body.paragraphs.length, original ? original.paragraphs.length : 0);
  for (let index = 0; index < count; index++) {
    const source = original && original.paragraphs[index];
    const paragraph = body.paragraphs[index];
    if (original && source) rows.push({ field: original.field, lang: original.lang, paragraph: source, index });
    if (paragraph) rows.push({ field: body.field, lang: body.lang, paragraph, index });
  }
  return rows;
}
