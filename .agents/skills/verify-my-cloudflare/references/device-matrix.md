# Device and input matrix

Use CSS pixels. Record viewport, color scheme, real browser or emulated user agent, input and actual scroll container. Capture screenshots at the top, during scroll and at the end of long regions. Check the active control, unobscured last item and any unintended scrollbar or page-wide overflow.

| Profile                                 | Recommended checks                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 393 × 844 phone, light and dark         | Navigation, keyboard, dock, selection, sheets, cancel/retry, saved marks and progress                      |
| 320 × 568 narrow phone, dark            | Search draft and cancel hover, login keypad, wrapped titles, share URL, confirmation targets and scrolling |
| 568 × 320 landscape and shorter windows | Login, share, long-dialog text and pinned actions. Confirm the action is reachable with limited height     |
| Desktop, light and dark                 | Mouse hover, keyboard focus restoration, Escape, clipboard, column and dock alignment                      |
| 540 × 664 Kindle viewport               | Long press, gutter paging, plain and Zen column bounds, Japanese readings, wide tables and pitch charts    |

Check vertical lists, nested result panes, article bodies, Zen, AI responses, settings and modal content independently. Pan wide tables, code and pitch diagrams horizontally. Check keyboard activation and pointer taps separately. A pointer action should not leave a focus outline. Keyboard return should keep focus with the short line. Do not clear focus to hide a defect.

Run `npm run build` followed by `npm run check:client` for compatibility and browser tests. Report Chrome 73 syntax checks, Silk 80 user-agent emulation and physical device runs separately. A resized desktop window proves layout only. Use actual browser touch input for gesture evidence.
