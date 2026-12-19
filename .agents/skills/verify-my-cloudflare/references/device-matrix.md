# Device and input matrix

Use CSS pixels. Record viewport, color scheme, real browser or emulated user agent, input and actual scroll container. Capture screenshots at the top, during scroll and at the end of long regions. Check the active control, unobscured last item and any unintended scrollbar or page-wide overflow.

| Profile                                 | Recommended checks                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 393 × 844 phone, light and dark         | Navigation, keyboard, dock, selection, sheets, cancel/retry, saved marks and progress                      |
| 320 × 568 narrow phone, dark            | Search draft and cancel hover, login keypad, wrapped titles, share URL, confirmation targets and scrolling |
| 568 × 320 landscape and shorter windows | Login, share, long-dialog text and pinned actions. Confirm the action is reachable with limited height     |
| Desktop, light and dark                 | Mouse hover, keyboard focus restoration, Escape, clipboard, column and dock alignment                      |
| 540 × 664 at `/e-reader`                | Long press, gutter paging, plain and Zen column bounds, Japanese readings, wide tables and pitch charts    |

Check vertical lists, nested result panes, article bodies, Zen, AI responses, settings and modal content independently. Pan wide tables, code and pitch diagrams horizontally. Check keyboard activation and pointer taps separately. A pointer action should not leave a focus outline. Keyboard return should keep focus with the short line. Do not clear focus to hide a defect.

Run `npm run build` followed by `npm run check:client` for compatibility and browser tests. Report Chrome 73 syntax checks, Silk 80 user-agent emulation and physical device runs separately. A resized desktop window proves layout only. Use actual browser touch input for gesture evidence.

## Compare reader editions

Open `/reader` and `/e-reader` on the same build. Keep the browser, user agent, viewport, touch input, session and article fixed. Start at 393 × 844 in dark mode with motion allowed. Repeat in light mode. The path alone selects the edition.

| Action | Standard reader | E-reader |
| --- | --- | --- |
| Switch categories, reload and open **账户** | Home is `/reader`. Settings use `/settings`. | Home is `/e-reader`. Settings use `/e-reader/settings`. |
| Scroll the list and open search | The page follows the system theme. The dock and search bar have shadows. | Black text on white in both themes. Check for crisp borders without blur, shadow or fading edges on these controls. |
| Pull to refresh | The dots move in sequence during refresh. | The dots stay still. The list refreshes. |
| Open the same article and scroll | `/r/{code}` shows a theme-colored progress bar. | `/e-reader/r/{code}` shows black progress on a light gray `#ddd` track. |
| After login, hold plain text with highlights enabled | Let the browser select text. The hold must leave **专注摘录** closed. | Open **专注摘录** without a native selection. A short tap or scroll must leave it closed. |
| Open **分享** or a highlight removal dialog | Check the scroll shadow when content overflows. | Check the same overflow without a gradient. The last item must remain reachable. |

For `list-categories`, sign in and switch from **全部** to **收藏**. Check `?tab=likes`. Return to **全部**, then tap **收藏** and **书刊** in quick succession. Only **书刊** should have `aria-current="page"`. Check `?tab=reading` and the highlight alignment.

- On builds with sliding category selection, capture the standard highlight in motion. Check that a second tap redirects it to the last choice.
- On `/e-reader`, require immediate switching without a glass effect.
- With reduced motion, require immediate switching on both paths.

Delay article loading on both paths. The two rings pulse even on `/e-reader`. With reduced motion they stay still. Check they disappear when the body arrives. For guests, a hold opens no app tools on either path. Follow [selection](../features/selection.md) for the touch-only check.

Keep separate [evidence](evidence.md) for each path under the same check ID. Capture before, during and after each transition. For immediate switches, check the tab bar for unexpected animations as you tap. Mark any untested edition explicitly.
