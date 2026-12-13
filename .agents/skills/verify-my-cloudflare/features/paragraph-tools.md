# Paragraph tools

Readers select a paragraph, lines, sentences, or characters to copy, highlight, or request an explanation.

## Sub-features

- `paragraph-panel` shows 解释, 划线 and 复制 in a floating toolbar below the selected paragraph. It flips above when space is tight. A tap on a highlight targets the saved text.
- `token-selection`: long-press the selected paragraph, or long-press an unselected paragraph, to split it. Multiple logical lines (explicit breaks and Markdown blocks or list items) open a line list (`选择行`). One logical line with more than one sentence opens sentences directly (`选择句子`). One logical line with a single sentence opens characters directly (`选择文字`). A layer with only one item is skipped. Long-press a line to open its sentences when that line has more than one sentence; otherwise that long-press opens the line's characters. Long-press a sentence to open its characters and punctuation. Each line and sentence item shows its full text, wraps naturally, and the list scrolls after its max height. Line and sentence lists keep their scroll positions separately.
- `highlight-save-delete`: saved highlights persist and can be removed.
- `copy` copies the paragraph or selected ranges in reading order. Adjacent ranges retain their intervening whitespace. Separate ranges use a newline.
- `paragraph-explain`: the full-screen view shows the excerpt and streams the explanation as readable Markdown.

## How to get to it (user POV)

Open a normal `/r/{code}` article and scroll. One tap on text restores the dock and selects the paragraph. Tap the same paragraph again to dismiss its tools. Long-press text directly to open the full-screen chooser. With no selection, only the centered close button is visible. Select text to reveal the floating toolbar with a separate exit button on its right. Deselect everything to center the exit button again. Close to resume reading in place.

## Driving it with Orca

Preconditions:

- Selection/splitting and highlight CRUD require opt-in local auth plus migrated isolated local D1. They only read Notion content; no disposable Notion page is needed. AI tools require an explicitly authorized test `AI302_API_KEY` and incur upstream API calls. The parent helper omits AI keys even with local auth.

- **Panel.** Open an actual paragraph via its fresh snapshot ref. A click must select the paragraph and show whole-paragraph actions, with no `.line-item` and no `.token`. Compare paragraph positions and the scroll offset before and after the tap. Check placement near the bottom of the screen. Click outside and require dismissal. After each paragraph action, verify the toolbar and selection marker disappear immediately, the dock stays visible and a completed write leaves the toolbar closed. In signed-out baseline, record the authorization prompt instead of claiming selection/save success.
- **Full-screen selection.** Long-press with the dock hidden and visible. Check each available level, including individual characters, spaces and punctuation. Confirm scrolling long content leaves the controls reachable. Select in reverse order and check the copied text in an isolated browser. Return to the previous level and verify its selection and scroll offset. Close and check the article position and dock state.
- **Save.** Choose 划线, require the chosen text visibly marked, leave and reopen the article, then find the record in 划线 and return through its hash link. Verify the corresponding local D1 row with a read-only query. Repeating an identical save must not duplicate the record.
- **Delete.** Click an existing highlight and choose 取消划线. Require the mark to disappear on reopen and its D1 row to be absent. Do not delete another run's records.
- **Explanation.** Test 解释 with authorized AI credentials only. Check the excerpt, progressive output, final Markdown and manual retry after interruption. Close during generation to check cancellation. Verify that the paragraph toolbar stays closed on return to the article. When starting from the full-screen chooser, verify its selection is still active on return. Use bilingual reading mode for the original text.

## Gotchas

- Missing auth, AI key, or saved highlight seed is a failed prerequisite; do not substitute a different article/control and claim the journey passed.
- Controls are not available on public shared pages. The default baseline can prove their absence and the signed-out prompt only.
- Release after a long press has a guard to avoid selecting a character accidentally. Use actual input and wait for the visible selection state. Movement, scrolling, cancellation, and a second touch must cancel a pending hold.
- Writes are limited to 1500 non-whitespace UTF-16 units per selection and 200 highlights per article. Overlap removal targets the clicked innermost mark.
