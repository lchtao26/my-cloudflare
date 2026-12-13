import assert from "node:assert/strict";
import test from "node:test";
import { modeForHighlight, readMode, readingRows, rememberMode, type ParagraphSource } from "../src/reader/reading-mode.ts";

test("each article remembers its own mode, including a return to translation", () => {
  const initial = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map([
    ["read-view:old", "original"],
    ["read-view:unknown", "invalid"],
  ]);
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: values.get.bind(values), setItem: values.set.bind(values) } });
    assert.equal(readMode("old"), "original");
    assert.equal(readMode("unknown"), "translation");
    rememberMode("first", "bilingual");
    assert.equal(readMode("second"), "translation");
    rememberMode("second", "original");
    assert.equal(readMode("first"), "bilingual");
    rememberMode("first", "translation");
    assert.equal(readMode("first"), "translation");
    assert.equal(readMode("second"), "original");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("Storage blocked");
      },
    });
    assert.doesNotThrow(() => rememberMode("second", "bilingual"));
    assert.equal(readMode("second"), "translation");
  } finally {
    if (initial) Object.defineProperty(globalThis, "localStorage", initial);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("highlight links expose the target language without leaving a bilingual view", () => {
  assert.equal(modeForHighlight("original", "translation"), "translation");
  assert.equal(modeForHighlight("translation", "original"), "original");
  assert.equal(modeForHighlight("original", "terms"), "original");
  assert.equal(modeForHighlight("bilingual", "original"), "bilingual");
  assert.equal(modeForHighlight("bilingual", "translation"), "bilingual");
});

function paragraph(quote: string, start: number) {
  return { parts: [{ text: quote }], quote, start, end: start + quote.length };
}
const translated: ParagraphSource = { field: "translation", lang: "zh", paragraphs: [paragraph("你好", 0), paragraph("世界", 2)] };
const original: ParagraphSource = { field: "original", lang: "en", paragraphs: [paragraph("Hello", 0), paragraph("world", 5)] };

test("interleaved paragraphs preserve language, field, and independent highlight offsets", () => {
  assert.deepEqual(
    readingRows(translated, original).map(row => [row.field, row.lang, row.index, row.paragraph.quote, row.paragraph.start]),
    [
      ["original", "en", 0, "Hello", 0],
      ["translation", "zh", 0, "你好", 0],
      ["original", "en", 1, "world", 5],
      ["translation", "zh", 1, "世界", 2],
    ],
  );
});

test("single language and uneven bilingual bodies retain every paragraph in order", () => {
  const quotes = (rows: ReturnType<typeof readingRows>) => rows.map(row => row.paragraph.quote);
  assert.deepEqual(quotes(readingRows(original)), ["Hello", "world"]);
  assert.deepEqual(quotes(readingRows(translated, { ...original, paragraphs: original.paragraphs.slice(0, 1) })), ["Hello", "你好", "世界"]);
  assert.deepEqual(quotes(readingRows({ ...translated, paragraphs: translated.paragraphs.slice(0, 1) }, original)), ["Hello", "你好", "world"]);
});

test("a paired cover appears once without an empty translation row or a shift in later source indices", () => {
  const cover = { image: "/read/p/book/cover" };
  const photo = { ...paragraph("", 0), parts: [{ text: "", markdown: [] }, cover, { text: "", markdown: [] }] };
  const source = { ...original, paragraphs: [photo, paragraph("Next", 0)] };
  const translation = { ...translated, paragraphs: [photo, paragraph("下一段", 0), photo] };
  const rows = readingRows(translation, source);
  assert.deepEqual(
    rows.map(row => [row.field, row.index]),
    [
      ["original", 0],
      ["original", 1],
      ["translation", 1],
      ["translation", 2],
    ],
  );
  assert.equal(readingRows(translation)[0]!.paragraph.parts[1], cover);
});

test("bilingual image merging preserves both captions, other images and the original selection offsets", () => {
  const common = { image: "/read/p/book/figure" };
  const other = { image: "/read/p/book/map" };
  const caption = { text: "图注" };
  const source = { ...paragraph("Figure", 7), parts: [common, { text: "Figure" }] };
  const translation = { ...paragraph("图注", 12), parts: [common, caption, other] };
  const rows = readingRows({ ...translated, paragraphs: [translation] }, { ...original, paragraphs: [source] });
  assert.deepEqual(
    rows.map(row => row.parts),
    [source.parts, [caption, other]],
  );
  assert.equal(rows[1]!.paragraph, translation);
  assert.deepEqual(translation.parts, [common, caption, other]);
});
