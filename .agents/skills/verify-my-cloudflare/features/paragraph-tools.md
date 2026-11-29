# Paragraph tools

Readers select a paragraph, lines, or characters to highlight, remove a highlight, match original text, or ask for an explanation.

## Sub-features

- `paragraph-panel`: click a paragraph to select the whole paragraph. The bar shows whole-paragraph actions and does not split the text. Click the same paragraph or outside the bar to dismiss it.
- `token-selection`: long-press the selected paragraph, or long-press an unselected paragraph, to split it. Multiple logical lines (explicit breaks and Markdown blocks or list items) open a line list. One logical line opens characters directly. Long-press one line to choose its characters and punctuation. Each line item shows its full text, wraps naturally, and the list scrolls after its max height.
- `highlight-save-delete`: saved highlights persist and can be removed.
- `original-match`: eligible translated text gets a matched original paragraph.
- `paragraph-explain`: explanation appears in its dialog with readable Markdown.

## How to get to it (user POV)

Open a normal `/r/{code}` article and click a `[data-paragraph]`. The paragraph highlights and the bar stays on whole-paragraph actions: there is no 选择行 group and no character buttons. Click that paragraph again, or click outside the bar, to dismiss it. Long-press the selected paragraph, or long-press another paragraph directly. Movement or scrolling past the threshold cancels the hold, and the click that follows a completed hold must not select a line or character. Paragraphs with more than one logical line then open the 选择行 group. Each `.line-item` shows that line's full text and wraps inside the button; `#body-preview-scroll` scrolls vertically once the list exceeds its max height. Click one or more `.line-item` buttons to select lines, or long-press one line to open 选择文字 for that line. A paragraph with one logical line opens character selection directly, even when that line wraps on screen. First-stage and single-line 关闭 dismisses the panel and clears the selection. Second-stage 返回 restores the line list and its selections. The whole-paragraph bar has no 关闭 button. Keyboard users can activate 拆分, then each line's 按字选择, instead of holding. Existing marked text opens its removal action. The 划线 category links back to saved text. Public `/s/` pages omit these private actions.

## Driving it with Orca

Preconditions:

- Selection/splitting and highlight CRUD require opt-in local auth plus migrated isolated local D1. They only read Notion content; no disposable Notion page is needed. Original matching also needs paired original/translation; AI tools require an explicitly authorized test `AI302_API_KEY` and incur upstream API calls. The parent helper omits AI keys even with local auth.

- **Panel.** Open an actual paragraph via its fresh snapshot ref. A click must select the paragraph and show whole-paragraph actions, with no `.line-item` and no `.token`. Click outside and require dismissal. In signed-out baseline, record the authorization prompt instead of claiming selection/save success.
- **Lines and characters.** With local auth, click a paragraph that contains explicit breaks or Markdown blocks and require the bar to stay on the whole paragraph. Then use a real long-press on that paragraph. Compare `.line-item` text with those logical lines. A screen soft wrap must stay inside one item, and the item must show its full text without single-line clipping. When the list is taller than `#body-preview-scroll`, scroll that container and require the overflow text to come into view. Select adjacent and disjoint lines. Use real long-press input on one `.line-item`, then require only that line's characters in 选择文字 and no character selected on release. Select characters and inspect their action ranges. 返回 must restore the selected lines. 关闭 must dismiss the panel and clear the paragraph selection. Repeat with a single logical line, which long-press opens directly as characters, and with a different paragraph, which returns to the whole-paragraph bar. Check the keyboard 拆分 control and the per-line 按字选择 control, including focus on return. A synthesized hold event is diagnostic only. If using an isolated component harness, label it as component proof and report authenticated save and AI journeys separately.
- **Save.** Choose 划线, require the chosen text visibly marked, leave and reopen the article, then find the record in 划线 and return through its hash link. Verify the corresponding local D1 row with a read-only query. Repeating an identical save must not duplicate the record.
- **Delete.** Click an existing highlight and choose 取消划线. Require the mark to disappear on reopen and its D1 row to be absent. Do not delete another run's records.
- **AI dialogs.** Choose 显示原文 or 解释 on an eligible paragraph. Require the pending state, completed dialog text, and outside/Escape dismissal. Save the resulting screenshot and a redacted network status; do not record API keys. Whole-paragraph explanations do not create highlight rows. Line and character explanations save their selected ranges.

## Gotchas

- Missing auth, AI key, translated/original pair, or saved highlight seed is a failed prerequisite; do not substitute a different article/control and claim the journey passed.
- Controls are not available on public shared pages. The default baseline can prove their absence and the signed-out prompt only.
- Release after a long press has a guard to avoid selecting a character accidentally. Use actual input and wait for the visible selection state. Movement, scrolling, cancellation, and a second touch must cancel a pending hold.
- Writes are limited to 1500 non-whitespace UTF-16 units per selection and 200 highlights per article. Overlap removal targets the clicked innermost mark.
