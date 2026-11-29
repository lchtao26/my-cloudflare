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
- **Controls.** Click visible article text or its heading to reveal chrome, then open `文章操作`. Choose 显示原文/显示翻译 when present and verify the alternate visible body/language. An article without original text does not prove switching. Signed-out chrome shows 请登录; paragraph selection itself needs local auth and D1.
- **Resume locally.** Inspect the actual scrollport, then run `orca exec --page "$VERIFY_PAGE" --command "scroll down 500 --selector .reader-scroll" --json` for a nested detail. Record its offset and visible text, leave using browser Back without scrolling to the footer, reopen the same title through the UI, and require the same text to be visible. Test signed out to isolate local progress. Browser reload is an additional resume entry, with its own evidence.
- **Navigate.** At article bottom, snapshot 文章导航. Click enabled 上一篇 or 下一篇 and require a changed code/title in the same category context. Return through browser history and verify the source list location; normal detail has no 返回 link.
- **Related.** Reveal chrome, open 相关文章, and require its dialog plus settled matching results or explicit empty state. Close it through 关闭/Escape. A pending blank dialog alone does not prove results.
- **Share.** Reveal chrome, open `文章操作`, then 分享. Require copy confirmation and inspect the copied URL if the browser guide permits clipboard reads. There is no persistent share-link field. Open `/s/{current code}` in another task-owned signed-out tab and require readable title/body with no article navigation, private controls, or progress requests. If copied clipboard contents cannot be read, label the independently constructed URL proof separately. Close the extra tab during cleanup.

## Gotchas

- Normal public article reading is available without PIN. The README's older authorization wording is not the verification contract; current routes/source and live behavior are.
- A first surface click reveals chrome and a second dismisses it; with auth and D1, paragraph clicks select text instead. Do not look for historical 文章/段落/分享 tabs.
- Source text may be Japanese, English, or Chinese. Compare the chosen seed's actual title/body; do not assume every article has a translation, image, or terminology section.
- No signed-out remote progress request is expected; shared pages must not save local or remote progress.
