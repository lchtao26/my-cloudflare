# Search

Readers search article titles, authors and text, browse results, and return to their place.

## Sub-features

- `list-search` Submit a keyword, open a result, and load more results.
- `search-return` Preserve draft, results, scroll and focus after reading a result.
- `search-states` Show loading, no matches, offline and retry states without discarding existing results.
- `search-dismiss` Cancel or press Escape and return focus to the trigger.

## How to get to it (user POV)

Open `/reader` and tap 搜索文章 in the bottom dock, or press `/` outside editable fields and dialogs. For article-specific search see [related articles](related.md).

## Driving it with Orca

- **Search.** With doctor passing, tap 搜索文章 and submit a keyword from a known article. Check that a body-only match includes a short excerpt. A title match needs no extra snippet. Open a match. Submit an unmatched keyword and require the empty message. At 320px check placeholder 搜索文章, hint 可搜标题、作者或正文, and scrolling results above the fixed search bar. Clear the term and check input focus.
- **Return and dismiss.** Submit a match, scroll results, edit the draft without submitting, and check the bottom bar names the last submitted query. Record the draft, visible result and `.search-body.scrollTop`. Open it and use browser Back; require the same draft, submitted-query notice, results, position and link focus. Submit the draft with **搜索** and check the notice disappears. Repeat with article 返回. Cancel or press Escape and require focus on 搜索文章. Tab shows a short focus line; pointer actions leave no outline.
- **Offline and retry.** Take only the browser context offline, submit a search and check the offline message and 重试. Restore connectivity and wait for results. Go offline again and tap 加载更多; existing results remain visible and new results append after reconnecting. Observe loading and retry states before claiming them.

## Gotchas

Use fresh snapshot refs after navigation. Do not replace `/api/read/search` with a mock to claim UI proof. Search pagination needs enough matches; unavailable seed content or network controls are explicit gaps.
