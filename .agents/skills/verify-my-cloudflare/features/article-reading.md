# Article reading and sharing

Readers open full articles, switch available original text, resume local progress, navigate related articles, and read a public share without private controls.

## Sub-features

- `article-body`: title, author/source metadata, paragraphs, images, and available terminology.
- `article-original`: display original text when supplied alongside translation.
- `article-local-progress`: leave and reopen a normal detail to resume locally.
- `article-navigation`: 返回 restores the source list or opens the list for a direct visit.
- `article-related`: 相关文章 searches by the article's source and author.
- `article-share`: share link and public `/s/{code}` view.

## How to get to it (user POV)

Click a list article, open `/r/{code}` directly using a code returned by doctor, or open its `/s/{code}` share address. Normal articles have a bottom dock. Shared articles show a live progress line and omit the dock, saved highlights and progress storage.

## Driving it with Orca

Preconditions:

- Doctor passes and its `article_code` has nonempty body. Original-text switching needs an article with both versions. Images/terms need suitable upstream seed content.

- **Read detail.** From `/reader`, snapshot, click a visible title's ref and require its heading and body on `/r/`. Run `orca screenshot --page "$VERIFY_PAGE" --json`; copy and inspect the PNG. Use `orca snapshot --page "$VERIFY_PAGE" --json` to save metadata and text evidence. No horizontal clipping should appear at 393px.
- **Controls.** Scroll to hide the dock. Tap unmarked text once to show the dock. Tap again to hide it. Verify that the text stays in place and no paragraph controls appear.
- **Images.** With the dock hidden, tap a standalone image twice. The first tap should show the dock and the second should hide it. Check that the image stays in place. If an image links elsewhere, verify that tapping it follows the link without toggling the dock.
- **Reading modes.** On a bilingual article, use 阅读模式 to switch between 译文, 原文 and 双语对照. Reopen the article and check the chosen mode. If corresponding paragraphs show the same image in 译文 and 原文, verify that 双语对照 displays it once.
- **Resume locally.** Inspect the actual scrollport, then run `orca exec --page "$VERIFY_PAGE" --command "scroll down 500 --selector .reader-scroll" --json` for a nested detail. Record its offset and visible text, leave using browser Back without scrolling to the footer, reopen the same title through the UI, and require the same text to be visible. Test signed out to isolate local progress. Check reload separately. For the top track and 同步 or 忽略 prompts, follow the [signed-in progress checks](saved-state.md).
- **Navigate.** Open an item from a scrolled category list. Tap 返回 in 文章导航 and verify the [list position](list-navigation.md). In a fresh tab, go directly to `/r/{code}`, tap 返回 and check that `/reader` opens.
- **Related.** Open 相关文章 from the dock. Wait for results or an explicit empty state. Check that the sheet stays near the bottom for short results and that long results scroll below the search field. The initial results should exclude the current article. If the source and author match, check that the default keywords and each byline show the value once. Replace the keywords with its title and press Enter. If it matches, expect 正在阅读 in place of a link. Close with 关闭 or Escape. Reopen the sheet and follow a different result.
- **Share.** Tap 分享 in the dock. Verify that the sheet sits above the bottom edge with space on both sides. Check the preview and full share URL. At 320px, use a long host and check that the path and short code stay together without horizontal scrolling. Only 复制链接 should copy. Block the Clipboard API alone and check the legacy copy fallback. If both methods fail, require the full URL selected and 请手动复制链接.
- **Public share.** Open the copied `/s/{code}` URL in a separate signed-out context and require readable title/body without private controls. Scroll the article and check that the progress line advances. Verify no progress requests or new `eink-progress:` keys in local storage. If copied clipboard contents cannot be read, label the independently constructed URL proof separately. Close the extra tab during cleanup.

## Gotchas

- Normal public article reading is available without PIN. The README's older authorization wording is not the verification contract; current routes/source and live behavior are.
- A tap on plain text toggles the dock. A tap on a saved highlight opens actions for that highlight and preserves dock visibility. Long-press a paragraph to enter Zen or see a sign-in prompt.
- Source text may be Japanese, English, or Chinese. Compare the chosen seed's actual title/body; do not assume every article has a translation, image, or terminology section.
- No signed-out remote progress request is expected; shared pages must not save local or remote progress.
