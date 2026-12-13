# Article reading and sharing

Readers open full articles, switch available original text, resume local progress, navigate related articles, and read a public share without private controls.

## Sub-features

- `article-body`: title, author/source metadata, paragraphs, images, and available terminology.
- `article-original`: display original text when supplied alongside translation.
- `article-local-progress`: leave and reopen a normal detail to resume locally.
- `article-navigation`: previous/next article preserves category context; browser Back returns to the source list.
- `article-related`: 相关文章 searches by the article's source and author.
- `article-share`: share link and public `/s/{code}` view.

## How to get to it (user POV)

Click a list article, open `/r/{code}` directly using a code returned by doctor, or open its `/s/{code}` share address. Normal details expose article navigation; shared details omit private actions and progress.

## Driving it with Orca

Preconditions:

- Doctor passes and its `article_code` has nonempty body. Original-text switching needs an article with both versions. Images/terms need suitable upstream seed content.

- **Read detail.** From `/reader`, snapshot, click a visible title's ref and require its heading and body on `/r/`. Run `orca screenshot --page "$VERIFY_PAGE" --json`; copy and inspect the PNG. Use `orca snapshot --page "$VERIFY_PAGE" --json` to save metadata and text evidence. No horizontal clipping should appear at 393px.
- **Controls.** Scroll to hide the dock. Tap unmarked text once to show the dock. Tap again to hide it. Verify that the text stays in place and no paragraph controls appear. On a bilingual article, use the reading mode button to switch between 译文, 原文 and 双语对照. Reopen the article and check the chosen mode. With local authentication and D1, check the top progress track and an offer from a second browser session. 同步 should resume at the saved position. 忽略 should leave the current position unchanged.
- **Resume locally.** Inspect the actual scrollport, then run `orca exec --page "$VERIFY_PAGE" --command "scroll down 500 --selector .reader-scroll" --json` for a nested detail. Record its offset and visible text, leave using browser Back without scrolling to the footer, reopen the same title through the UI, and require the same text to be visible. Test signed out to isolate local progress. Browser reload is an additional resume entry, with its own evidence.
- **Navigate.** At article bottom, snapshot 文章导航. Click enabled 上一篇 or 下一篇 and require a changed code/title in the same category context. Return through browser history and verify the source list location; normal detail has no 返回 link.
- **Related.** Reveal chrome, open 相关文章, and require its dialog plus settled matching results or explicit empty state. Check that the sheet stays near the bottom for short results and that long results scroll below the search field. Edit the keywords next to the search icon and submit. Check that identical source and author appear once in the default keywords and results. Close it through 关闭 or Escape. A pending blank dialog alone does not prove results.
- **Share.** Tap 分享 in the dock. Verify the preview and full share URL. At 320px, use a long host and check that the path and short code stay together without horizontal scrolling. Only 复制链接 should copy. If clipboard access is denied, require the selected link and a manual copy prompt. Open `/s/{current code}` in another task-owned signed-out tab and require readable title/body with no article navigation, private controls, or progress requests. If copied clipboard contents cannot be read, label the independently constructed URL proof separately. Close the extra tab during cleanup.

## Gotchas

- Normal public article reading is available without PIN. The README's older authorization wording is not the verification contract; current routes/source and live behavior are.
- A tap on plain text toggles the dock. A tap on a saved highlight opens actions for that highlight and preserves dock visibility. Long-press a paragraph to enter Zen or see a sign-in prompt.
- Source text may be Japanese, English, or Chinese. Compare the chosen seed's actual title/body; do not assume every article has a translation, image, or terminology section.
- No signed-out remote progress request is expected; shared pages must not save local or remote progress.
