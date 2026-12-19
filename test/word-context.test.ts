import assert from "node:assert/strict";
import test from "node:test";
import type { Excerpt } from "../src/server/content.ts";
import { articleParagraphs } from "../src/server/paragraphs.ts";
import { parseSelection } from "../src/server/selection.ts";
import { wordContexts } from "../src/server/word-context.ts";
import { canonicalText } from "../src/reader/highlight-anchor.ts";

function select(article: string, phrases: string[], language = "ja") {
  const paragraphs = articleParagraphs("", article);
  const text = canonicalText(paragraphs.map(p => p.quote).join(""));
  let cursor = 0;
  const ranges = phrases.map(quote => {
    const clean = canonicalText(quote);
    const start = text.indexOf(clean, cursor);
    assert.ok(start >= 0);
    cursor = start + clean.length;
    return { quote, start, end: cursor };
  });
  const selection = parseSelection(1, new URLSearchParams({ field: "original", ranges: JSON.stringify(ranges) }));
  const excerpt = { title: "小説", originalLang: language, author: "作者", sourceTitle: "書名", chapter: "第三章" } as Excerpt;
  return { ...selection, paragraphs, text, excerpt };
}

test("vocabulary keeps repeated Japanese words at their actual offsets and skips other paragraphs", () => {
  const selection = select("前の段落。\n\n雨が降った。傘と傘を交換した。晴れた。\n\n次の段落。", ["傘", "傘", "晴れた"]);
  const [first, second, third] = wordContexts(selection);
  assert.equal(first.key, second.key);
  assert.equal(first.lang, "ja");
  assert.equal(first.details.before, "雨が降った。");
  assert.equal(first.text, "傘と傘を交換した。");
  assert.equal(first.details.offset, 0);
  assert.equal(second.details.offset, 2);
  assert.equal(second.details.after, "晴れた。");
  assert.equal(third.details.after, "");
  assert.doesNotMatch(JSON.stringify([first, second, third]), /段落/);
});

test("context preserves the source spaces, sentence boundaries and punctuation even if the request omits spaces", () => {
  const [entry] = wordContexts(select("Dr. Jones came in. She turned down his offer. He left.", ["turneddown"], "en"));
  assert.equal(entry.details.before, "Dr. Jones came in.");
  assert.equal(entry.details.word, "turned down");
  assert.equal(entry.text, "She turned down his offer.");
  assert.equal(entry.details.after, "He left.");
  const [cross] = wordContexts(select("昨日は雨。今日は晴れ。", ["雨。今日は"]));
  assert.equal(cross.word, "雨。今日は");
  assert.equal(cross.text, "昨日は雨。今日は晴れ。");
});

test("very long sentences stay bounded without splitting a surrogate pair or crossing fields", () => {
  const [entry] = wordContexts(select("Before. " + "𠮷".repeat(500) + "海" + "山".repeat(500) + "。次の文。", ["海"]));
  assert.equal(Array.from(entry.text).length, 483);
  assert.equal(entry.text[entry.details.offset], "海");
  assert.equal(entry.details.before, "");
  assert.equal(entry.details.after, "");
  assert.doesNotMatch(entry.text, /[\uD800-\uDFFF]/u);
  assert.throws(() => wordContexts(select("こんにちは。", ["。"])));
});

test("neighboring sentences must be short, distinct and in the selected paragraph", () => {
  const [entry] = wordContexts(select("あ".repeat(200) + "。風が吹く。風が吹く。", ["風"]));
  assert.equal(entry.text, "風が吹く。");
  assert.equal(entry.details.before, "");
  assert.equal(entry.details.after, "");
  const [left, right] = wordContexts(select("遠く。海。\n\n山。近く。", ["海", "山"]));
  assert.equal(left.details.after, "");
  assert.equal(right.details.before, "");
});

test("a phrase across paragraphs retains its exact UTF-16 offset and only its selected text", () => {
  const [entry] = wordContexts(select("𠮷と海。\n\n山と森。", ["海。山"]));
  assert.equal(entry.details.offset, 3);
  assert.equal(entry.position, 3);
  assert.equal(entry.head, "海。 山");
  assert.equal(entry.word, "海。\n\n山");
  assert.equal(entry.text.slice(entry.details.offset, entry.details.offset + entry.word.length), entry.word);
});
