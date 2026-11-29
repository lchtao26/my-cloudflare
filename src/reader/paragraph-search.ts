import type { ReaderArticle, ReaderField, ReaderParagraph } from "./data.ts";

export type ParagraphMatch = { section: "body" | "original" | "terms"; field: ReaderField; index: number; text: string };

export function searchParagraphs(data: ReaderArticle, query: string): ParagraphMatch[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const fields: Array<{ section: ParagraphMatch["section"]; field: ReaderField; paragraphs: ReaderParagraph[] }> = [
    { section: "body", field: data.field, paragraphs: data.body },
    ...(data.original.length ? [{ section: "original" as const, field: "original" as const, paragraphs: data.original }] : []),
    { section: "terms", field: "terms", paragraphs: data.terms },
  ];
  return fields.flatMap(({ section, field, paragraphs }) =>
    paragraphs.flatMap((paragraph, index) => (paragraph.quote.toLocaleLowerCase().includes(needle) ? [{ section, field, index, text: paragraph.quote }] : [])),
  );
}
