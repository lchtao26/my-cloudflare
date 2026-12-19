# Text selection and copy

Readers select a paragraph or a narrower range to copy or use paragraph tools.

## Sub-features

- `native-selection` uses browser selection for guests and an input-specific action menu for signed-in readers when highlights are enabled.
- `paragraph-panel` opens Zen with Enter on a focused paragraph or a long press in the `/e-reader/` edition.
- `token-selection` drills through logical lines, sentences and characters, skipping levels with only one item.
- `copy` preserves intervening whitespace in adjacent ranges and joins separate ranges in reading order with newlines.

## How to get to it (user POV)

Open a normal `/r/{code}` article. Tap plain text to toggle the dock. Focus a nonempty paragraph and press Enter, or long-press it in the `/e-reader/` edition, to open Zen. Select text to narrow the scope; clear it to restore the current level's default. Close to resume reading in place.

## Driving it with Orca

Use local auth for Zen. As a guest drag across text and check native selection without reader tools or a login prompt. Sign in and repeat; check the reader toolbar, selection across paragraphs in one field, and translation and original separately in 双语对照. A mixed-field selection must not offer a save. Copy and check the clipboard and dismissal.

On a signed-in iPhone at `/r/{code}`, long-press in the middle of a paragraph and extend the native selection across several lines. With the iOS menu still visible, check the reader actions are centered near the bottom, clear of the home indicator. Move the selection near the bottom and check the toolbar moves above it. Extend the selection across the screen and check both handles are reachable. Tap 划线 and verify the saved range matches the adjusted text. Tap a saved highlight separately and check its menu still points at the mark. Record real-device results separately. Browser automation can check toolbar geometry and the submitted range but cannot render the iOS menu.

Drag backward with the mouse. Pause before release and check the selection is visible without a menu. Release and check the menu appears clear of the text. Use a 320 × 220 viewport to check placement near the top edge. Scroll the selection out of view and back. The browser keeps the text selected and the menu stays closed.

For repeated text, select the second paragraph using parent element offsets. Check the submitted range points to the second occurrence even when both quotes are identical. The built-client cases in `test/reader-column.test.ts` cover this DOM boundary and the drag and scroll checks above.

Tap unmarked text twice and check only the dock toggles, without changing paragraph positions or scroll offset. Press Enter on a focused paragraph. Check no text is selected on release, 复制 copies the whole paragraph, and the toolbar and separate close button remain in place after selecting and clearing text. Repeat the long press in the `/e-reader/` edition. Guest long press stays native.

After signing in at `/e-reader`, start with a stable paragraph after images load. Without a system text selection, hold the paragraph to open Zen. Check that a short tap or scroll does not open it. Hold a line, then a sentence, tap individual characters, save and reload. Verify the exact marked text and a single local D1 row. Check the same user agent on both paths. Login, navigation, reload and logout must retain the edition. The built-client tests also cover a touch-only event stream when PointerEvent exists. Record hardware checks separately from emulation.

Use content with multiple logical lines and sentences. Check 选择行, 选择句子 and 选择文字, skipped single-item layers, full wrapped text and independent line and sentence scroll positions. Long-press a line or sentence to drill down. In a multi-sentence paragraph enter one sentence and copy with no characters selected; select and clear a character and repeat. Both copies contain only that sentence and its punctuation. Return and check selection and scroll position; close and check article position and dock state.

In 选择文字, tap punctuation and a space; the space alone does not change selection. Select characters on either side and check copying preserves the space. Use real touch to drag across wrapped rows, reverse across the start, release, add a separate range and copy in reading order. Cancel a drag and check the prior selection returns. Swipe the side margin to scroll long text without selecting; check controls remain reachable.

At 540 × 664 CSS pixels on `/e-reader/r/{code}`, compare both edges of a plain translation paragraph with `#body-preview` in Zen and 选择文字. Repeat at 390 and 720 pixels. In 解释 compare `#explanation-quote` and `#explanation-text`, including an expanded long excerpt, against those edges.

## Gotchas

Shared pages omit paragraph controls. A long-press release is guarded against accidental character selection; movement, scrolling, cancellation or a second touch cancels a pending hold. Use actual input and observe selection state.
