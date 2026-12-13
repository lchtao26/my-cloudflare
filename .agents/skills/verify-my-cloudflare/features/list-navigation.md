# List navigation

Readers browse categories, load subsequent items, open an article, and return to the same place in the originating list.

## Sub-features

- `list-categories`: 全部、阅读、收藏、划线.
- `list-pages`: subsequent articles load near the list end; highlights accumulate pages.
- `list-search`: search titles, authors and article text, then load more results.
- `list-return`: 返回 and browser Back preserve list identity and position, including after a long article visit.
- `list-gutters`: on touch devices, right/left outer whitespace moves down/up with overlapping visible content.
- `list-refresh`: pulling down at the top refreshes the active category.

## How to get to it (user POV)

Open `/reader` or select a category from 阅读分类. Direct category/page URLs such as `/reader?tab=reading` and `/reader?page=2` are also entry points. `tab=weekly` and `tab=novel` open 阅读. 收藏 uses `tab=likes`; 划线 uses `tab=highlights`. Use 搜索 in the list header. From an article, tap 返回 in the bottom dock or use browser Back.

## Driving it with Orca

Preconditions:

- Parent skill doctor passes. At least one category has enough articles for scrolling; pagination needs more than one upstream page. Anyone can view 划线. To populate the fresh local D1, [save a highlight](paragraph-tools.md) with local auth.
- Use a new owned tab. For each entry point, preserve before/after snapshots and action JSON.

- **First load.** With the production build serving `_shell.html`, open `/reader` and `/reader?tab=reading` directly in fresh tabs. Capture page errors from the start of navigation. Check for a single list header, a working 搜索 button and no hydration mismatch (React #418). The development server uses a different HTML path.
- **Browse.** Run `orca goto --page "$VERIFY_PAGE" --url "$VERIFY_BASE/reader" --json`, then `orca snapshot --page "$VERIFY_PAGE" --json`. Click the snapshot ref named 阅读 using `orca click --page "$VERIFY_PAGE" --element <snapshot-ref> --json`. Require the category URL and selected `aria-current=page`; record a visible title. For a seed with identical source and author, expect one byline value. Repeat the other category entries with their actual content preconditions.
- **Search.** Tap 搜索 and submit a keyword from a known article. Check results and open a match. Try an unmatched keyword and check the empty state. At 320px, check that the empty field shows 关键词 and the hint explains what readers can search.
- **Offline search.** Take only the browser context offline. Submit a search and check the offline message and 重试. Restore connectivity and wait for results. Go offline again and tap 加载更多. Verify that existing results remain visible and new results append after reconnecting.
- **Load more.** Run `orca scroll --page "$VERIFY_PAGE" --direction down --amount 600 --json` until the next page is requested. Record `a.item-link` titles, count, and hrefs before/after. Article data is a cumulative prefix (`page × 10`), and the UI displays the latest response rather than concatenating those overlapping responses. Highlights use separate pages that the UI accumulates. Require earlier article identities to remain without duplication; do not infer item loss from response replacement.
- **Open and return.** In a scrolled list, record window offset and an item title plus its viewport position with read-only `orca eval`. Click that visible item's fresh ref. Require `/r/` detail and readable body, then `orca back --page "$VERIFY_PAGE" --json`. Wait for settled content; require the same category, item, and viewport position. Repeat using 返回 in 文章导航. Also test an item loaded from a later page. Avoid clicking a newly prefetched different article by stale ref.
- **Long visit.** Repeat the preceding journey after more than five minutes in detail. Record timestamps and retain the source list tab/session. A unit clock override is diagnostic only; do not label it an actual long-duration browser run.
- **Touch page.** Set `orca viewport --page "$VERIFY_PAGE" --width 393 --height 844 --mobile --json` after each navigation. Use real browser touch input, from the current Orca guide, on right outer whitespace, then left. Record a bottom-visible line before and its top visibility after paging down; the reverse action should reconnect. If real touch input is unavailable, report a harness gap rather than synthetic success.
- **Refresh.** Use a real downward touch drag starting at the top of the list. Require refresh status then settled content for the same category. Browser reload does not prove pull-to-refresh.
- **Layout.** At narrow width, record list/header/category-column bounds and horizontal overflow. In detail, require `.reader-article` and a viewport-constrained `.reader-scroll` with increasing nested offset and unchanged window offset. This guards the layout used by Silk 80; modern browser pixels alone do not prove an old Silk runtime.

## Gotchas

- List scroll belongs to `window`; detail scroll belongs to `.reader-scroll`. Measure the visible item as well as the offset.
- Later-page article URLs carry article page context separately from the originating list. Returning must not switch to a new initial-page query.
- No highlight seeds exist in the default fresh D1. Do not mark highlighted-list pagination verified without creating sandbox highlights first.
- Retention is for the live app session. Full reload/tab eviction and live upstream content reorder are separate scenarios.
