import assert from "node:assert/strict";
import test from "node:test";
import { readerByline } from "../src/reader/data.ts";

test("matching source and author display once as the source", () => {
  assert.deepEqual(readerByline({ source: "  同一来源", author: "同一来源  " }), { source: "同一来源", author: "" });
});

test("distinct source and author keep their labels and casing", () => {
  assert.deepEqual(readerByline({ source: "  Source ", author: "  source  " }), { source: "Source", author: "source" });
});

test("each attribution can display on its own and blank values disappear", () => {
  assert.deepEqual(readerByline({ source: "  来源 ", author: " \t " }), { source: "来源", author: "" });
  assert.deepEqual(readerByline({ source: " \t ", author: "  作者  " }), { source: "", author: "作者" });
  assert.deepEqual(readerByline({ source: "", author: " \t " }), { source: "", author: "" });
});
