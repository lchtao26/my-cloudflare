# Article reading

Readers open a normal article, read its content, choose an available text mode and return to their list.

## Sub-features

- `article-body` Show title, author/source, paragraphs, images and available terminology.
- `article-original` Switch between translation, original and bilingual text when available.
- `article-navigation` Return to the source list or to `/reader` from a direct visit.
- `article-states` Show loading, offline, missing article and recoverable errors.

## How to get to it (user POV)

Open a list item or `/r/{code}` using doctor's article code. Tap unmarked text to toggle the bottom dock. See [progress](progress.md), [related articles](related.md), [sharing](sharing.md) and [selection](selection.md) for their journeys.

## Driving it with Orca

- **Read and navigate.** With doctor passing, click a visible list title and require its heading and readable body on `/r/`. Capture a snapshot and inspect a screenshot at 393px for clipping. From a scrolled category, tap 文章导航 → 返回 and verify [list position](home.md); direct-open `/r/{code}` in a fresh tab and require 返回 to `/reader`.
- **Guest privacy.** For a known saved article, compare signed-in and guest reads of `/api/r/{code}`. A guest still gets the body with no saved highlights, unmatched quotes, Notion URL or positive favorite flag. The [public share](sharing.md) remains readable without a collection key.
- **Controls and images.** Scroll to hide the dock; tap unmarked text twice and check the dock shows then hides without moving text or opening paragraph controls. On a standalone image repeat the toggles without moving it; an image link follows its destination instead.
- **Modes.** On an article with both versions, choose 阅读模式 → 译文, 原文 and 双语对照, then reopen and check the stored choice. Corresponding duplicated images appear once in bilingual view. Close the mode dialog without changing selection.
- **Failures.** Delay the article response and check for two expanding rings with the screen reader message 正在加载…. With reduced motion the rings stay still. Offline, expect 当前离线，联网后自动重试。 Open an invalid `/r/{code}` and require the missing-article message and a return action, without a retry for 404. A malformed direct path such as /r/missing can render the outer 404 with 返回列表. Check a valid-format unknown code separately. For a recoverable fetch failure require 重试, restore service and confirm readable body. Returning from an error must not change favorites or highlights.

## Gotchas

Public normal articles do not require a PIN. Article content varies; bilingual text, images and terminology need suitable seeds. Detail normally scrolls in `.reader-scroll`, with a window fallback when layout does not constrain it. Verify the actual scrollport and narrow layout; modern browser pixels do not prove Silk 80 behavior.
