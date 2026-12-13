import assert from "node:assert/strict";
import test from "node:test";
import { completeStudy, parseStudy, studyBody } from "../src/reader/study.ts";

const quote = "Go, go!\n雨が降る。";
const header = '["ja","用重复表示催促。",["快走！","要下雨了。"]]';
const first = '[1,"Go","/ɡoʊ/","动词","走。","Go now.","现在走。","什么语气？","祈使句。","go",1,null]';
const second = '[1,"go","/ɡoʊ/","动词","快走。","Go!","走！","为何重复？","强调催促。","",1,null]';
const third = '[2,"雨","あめ","名词","雨。","雨が降った。","下雨了。","怎么读？","あめ。","",0,1]';

test("study streams the overview and only finished entries, anchored to the original selection", () => {
  assert.equal(parseStudy(quote, header.slice(0, -1)), undefined);
  const prefix = [header, first, second.slice(0, -3)].join("\r\n");
  const partial = parseStudy(quote, prefix);
  assert.deepEqual(
    partial?.sentences.map(sentence => sentence.text),
    ["Go, go!", "雨が降る。"],
  );
  assert.equal(partial?.meaning, "快走！要下雨了。");
  assert.deepEqual(
    partial?.sentences.map(sentence => sentence.entries.length),
    [1, 0],
  );
  assert.equal(completeStudy(quote, prefix), false);
  const raw = [header, first, second, third].join("\n");
  const lesson = parseStudy(quote, raw)!;
  assert.equal(completeStudy(quote, raw), true);
  assert.deepEqual(
    lesson.sentences[0].entries.map(entry => [entry.start, entry.end, entry.word]),
    [
      [0, 2, "Go"],
      [4, 6, "go"],
    ],
  );
  const word = lesson.sentences[1].entries[0];
  assert.equal(word.head, "雨");
  assert.equal(word.reading, "あめ");
  assert.equal(word.pitch, 1);
  assert.equal(word.translation, "下雨了。");
  assert.equal(word.answer, "あめ。");
  assert.equal(word.brief, false);
});

test("invalid entries cannot replace the source, overlap another word or leave a sentence silently empty", () => {
  const raw = [header, first, first, second.replace('"go"', '"gone"'), third.replace('"雨"', '"雪"')].join("\n");
  assert.equal(completeStudy(quote, raw), false);
  assert.equal(parseStudy(quote, raw)?.sentences[0].entries.length, 1);
  for (const bad of ["{}", "null", "[1,2]", header.replace('"ja"', '"<script>"'), header.replace('"快走！",', ""), header.replace('"快走！"', "{}")]) {
    assert.equal(parseStudy(quote, bad), undefined);
  }
  for (const invalid of [third.replace('"雨が降った。"', '""'), third.replace('"あめ"', "null"), third.replace("[2,", "[0,"), third.replace("[2,", "[8,")]) {
    assert.equal(completeStudy(quote, [header, first, invalid].join("\n")), false);
  }
});

test("sense and pronunciation refer to the selected form, even when the dictionary head differs", () => {
  const raw = '["en","过去式。",["走了。"]]\n[1,"left","/left/","动词","离开。","I left early.","我早早走了。","什么时态？","过去时。","leave",0,null,"/liːv/"]';
  const word = parseStudy("left", raw)?.sentences[0].entries[0];
  assert.equal(word?.head, "leave");
  assert.equal(word?.word, "left");
  assert.equal(word?.reading, "/left/");
  assert.equal(word?.headReading, "/liːv/");
  assert.equal(completeStudy("leftover", raw), false);
  assert.equal(completeStudy("left", raw), true);
});

test("English phrases keep their reading and meaning when the model reduces the head to one word", () => {
  const raw = '["en","强调截止时间。",["到中午。"]]\n[1,"By noon","/baɪ nuːn/","介词短语","到中午。","By noon, it was dry.","到中午就干了。","和 at 一样吗？","这里强调截止时间。","noon",0,null,"/nuːn/"]';
  const entry = parseStudy("By noon", raw)?.sentences[0].entries[0];
  assert.equal(entry?.head, "By noon");
  assert.equal(entry?.reading, "/baɪ nuːn/");
  assert.equal(entry?.headReading, undefined);
});

test("an embedded substring does not hide a later English word, including after typographic apostrophes", () => {
  const raw = '["en","这里是短语。",["实际上。"]]\n[1,"in","/ɪn/","介词","在。","In practice.","实际上。","有何用法？","组成短语。","",1,null]';
  const lesson = parseStudy("Within view, in practice.", raw);
  assert.equal(lesson?.sentences[0].entries[0]?.start, 13);
  const contracted = raw.replace('"in","/ɪn/"', '"can’t","/kænt/"');
  assert.equal(parseStudy("I can't.", contracted)?.sentences[0].entries[0]?.word, "can't");
});

test("the model receives the reader's sentence boundaries even for initials and abbreviations", () => {
  const body = studyBody("Other title", "a hint", "Dr. Smith left. It was late!");
  assert.equal(body.store, false);
  assert.ok(body.input.includes('["Dr. Smith left.","It was late!"]'));
  assert.ok(body.input.includes("a hint"));
});
