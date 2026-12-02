import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { explanationMarkdown } from "../src/reader/explanation-markdown.ts";
import { renderMarkdown } from "../src/reader/markdown-elements.ts";

test("explanation Markdown preserves structure while treating HTML as text", () => {
  const nodes = explanationMarkdown("## 标题\n\n这段 **重要**，见 [来源](https://example.com)。\n\n- 第一项\n- 第二项\n\n```js\nconst x = 1;\n```\n\n<script>alert(1)</script>\n\n[危险](javascript:alert(1))");
  const json = JSON.stringify(nodes);
  for (const tag of ["h2", "strong", "a", "ul", "li", "pre", "code"]) assert.match(json, new RegExp(`"tag":"${tag}"`));
  assert.match(json, /"href":"https:\/\/example\.com"/);
  assert.match(json, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(json, /"tag":"script"|"href":"javascript:/);
});

test("article Markdown renders safe images without accepting unsafe URLs", () => {
  const nodes = explanationMarkdown("![图片](https://example.com/a.png) ![坏图](javascript:alert(1))", true);
  const json = JSON.stringify(nodes);
  assert.match(json, /"src":"https:\/\/example\.com\/a\.png"/);
  assert.doesNotMatch(json, /"src":"javascript:/);
});

test("renderMarkdown safely renders void elements such as hr, br, and img", () => {
  const nodes = explanationMarkdown("第一行  \n第二行\n\n---\n\n![图片](https://example.com/a.png)", true);
  const html = renderToStaticMarkup(createElement("div", null, renderMarkdown(nodes)));
  assert.match(html, /<br\/>/);
  assert.match(html, /<hr\/>/);
  assert.match(html, /<img src="https:\/\/example\.com\/a\.png" alt="图片"\/>/);
});

test("asterisk emphasis closes after punctuation when immediately followed by text", () => {
  for (const allowImages of [false, true]) {
    const html = (input: string) => renderToStaticMarkup(createElement("div", null, renderMarkdown(explanationMarkdown(input, allowImages))));
    assert.equal(html("1.   **厘清问题。**智能体会在受影响的系统中运行。"), "<div><ol><li><strong>厘清问题。</strong>智能体会在受影响的系统中运行。</li></ol></div>");
    assert.equal(html("**教程：**通过"), "<div><p><strong>教程：</strong>通过</p></div>");
    assert.equal(html("**Ground the problem.**The agent"), "<div><p><strong>Ground the problem.</strong>The agent</p></div>");
    assert.equal(html("**Tutorial:**Learning"), "<div><p><strong>Tutorial:</strong>Learning</p></div>");
    assert.equal(html("***label.***Next"), "<div><p><em><strong>label.</strong></em>Next</p></div>");
    assert.equal(html("** 厘清问题。**智能体"), "<div><p>** 厘清问题。**智能体</p></div>");
    assert.equal(html("**说明：从较高层面"), "<div><p>**说明：从较高层面</p></div>");
    assert.equal(html("_a._b"), "<div><p>_a._b</p></div>");
    assert.equal(html("2*(3+4)*5"), "<div><p>2*(3+4)*5</p></div>");
  }
});
