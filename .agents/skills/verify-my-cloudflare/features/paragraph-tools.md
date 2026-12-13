# Paragraph tools

Readers select a paragraph, lines, sentences, or characters to copy, highlight, or request an explanation.

## Sub-features

- `paragraph-panel` opens Zen on a long press. The toolbar shows 解释, 划线 and 复制 alongside a separate close button. With no selection, actions apply to the whole paragraph when Zen opens. After drilling down to characters, they apply to the current sentence or single-sentence line.
- `token-selection`: long-press a paragraph to choose text. Multiple logical lines (explicit breaks and Markdown blocks or list items) open a line list (`选择行`). One logical line with more than one sentence opens sentences directly (`选择句子`). One logical line with a single sentence opens characters directly (`选择文字`). A layer with only one item is skipped. Long-press a line to open its sentences when that line has more than one sentence; otherwise that long-press opens the line's characters. Long-press a sentence to open its characters and punctuation. Each line and sentence item shows its full text, wraps naturally, and the list scrolls after its max height. Line and sentence lists keep their scroll positions separately.
- `highlight-save-delete`: saved highlights persist and can be removed.
- `copy` copies the default scope or selected ranges in reading order. Adjacent ranges retain their intervening whitespace. Separate ranges use a newline.
- `paragraph-explain`: the full-screen view shows the excerpt and streams the explanation as readable Markdown.

## How to get to it (user POV)

Open a normal `/r/{code}` article. Tap plain text to toggle the dock. Tap a saved highlight to show 解释, 取消划线 and 复制 for that highlight. Long-press a paragraph, including text with a highlight, to open Zen. The text starts unselected. Select text to narrow the action scope. Clear the selection to restore the current level’s default scope. Close to resume reading in place.

## Driving it with Orca

Preconditions:

- Selection/splitting and highlight CRUD require opt-in local auth plus migrated isolated local D1. They only read Notion content; no disposable Notion page is needed. AI tools require an explicitly authorized test `AI302_API_KEY` and incur upstream API calls. The parent helper omits AI keys even with local auth.

- **Panel.** Tap unmarked text twice. Only the dock should toggle. Compare the paragraph positions and scroll offset before and after each tap. Long-press the paragraph. Verify no text is selected when you release. Choose 复制 and check the whole paragraph. Verify that the toolbar and close button stay in place when you select and deselect a sentence. When signed out, verify that only a long press prompts for login.
- **Zen width.** At 540 × 664 CSS pixels with a Kindle user agent, record the left and right edges of a plain paragraph in translation mode using `getBoundingClientRect()`. Long-press it and compare both edges of `#body-preview` with the paragraph. Repeat in 选择文字. Both edges should match even when the larger type changes the line breaks. Repeat at 390 and 720 pixels wide. Check that a swipe in the side margin scrolls long text.
- **Full-screen selection.** Long-press with the dock hidden and visible. Check each available level, including individual characters, spaces and punctuation. Confirm scrolling long content leaves the controls reachable. Select in reverse order and check the copied text in an isolated browser. Enter the first sentence of a multi-sentence paragraph. With no characters selected, verify that 复制 copies just that sentence, including punctuation. Select and clear one character, then verify the same default again. Check that 划线 saves only the sentence and that reopening its characters offers 取消划线. Return to the previous level and verify its selection and scroll offset. Close and check the article position and dock state.
- **Character drag.** Use real touch input in 选择文字. Tap one character, then drag across wrapped rows elsewhere. Check the inclusive range before lifting. Drag back across the start and check that the range shrinks and reverses. Release and verify the first selection survives and neither endpoint toggles. Drag again to add a separate range. Copy and verify the exact text in reading order. Cancel a drag and check that the previous selection returns. On long text, swipe the side margin to scroll without selecting characters.
- **Save.** Choose 划线, require the chosen text visibly marked, leave and reopen the article, then find the record in 划线 and return through its hash link. Verify the corresponding local D1 row with a read-only query. Repeating an identical save must not duplicate the record.
- **Highlight actions.** Save two separate highlights in one paragraph. With the dock visible and hidden, tap a highlight and check that its toolbar appears without opening Zen, shifting the text or toggling the dock. Tap the same highlight to dismiss, then test switching between highlights. Tap between two underlined lines of a wrapped highlight. Check that the toolbar appears. Dismiss it, then tap the last line and choose 复制. Check the full text and immediate dismissal. Long-press a highlight to enter Zen.
- **Delete.** Tap one of the two highlights saved during this run and choose 取消划线. Verify that the toolbar closes immediately, the other highlight remains and only the chosen row is gone in a fresh article read and local D1. In Zen, verify that selecting an exact match still offers 取消划线. Keep other runs’ records intact.
- **Explanation.** Test live AI only with authorized credentials. Try 解释 before and after selecting text. Check that the quotation matches the scope, the response streams, Markdown renders and interrupted requests offer a manual retry. Close during generation to check cancellation. The chooser should retain the selection. Also open 解释 by tapping a saved highlight. Verify the exact excerpt, no duplicate save and a return to the article with the toolbar dismissed. Without a selection, verify that explaining a whole paragraph or a focused sentence leaves highlights unchanged. Explicit selections are saved.

## Gotchas

- Missing auth, AI key, or saved highlight seed is a failed prerequisite; do not substitute a different article/control and claim the journey passed.
- Controls are not available on public shared pages. The default baseline can prove their absence and the signed-out prompt only.
- Release after a long press has a guard to avoid selecting a character accidentally. Use actual input and wait for the visible selection state. Movement, scrolling, cancellation, and a second touch must cancel a pending hold.
- Writes are limited to 1500 non-whitespace UTF-16 units per selection and 200 highlights per article. Check exact bounds and field when removing overlapping highlights.
