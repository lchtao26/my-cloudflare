# Home and list navigation

Readers browse article categories, page through lists, and return to the same item after reading.

## Sub-features

- `list-categories` Select 全部 or 书刊 as a guest and 收藏 after login and reselect the active category to return to the top.
- `list-pages` Load subsequent articles without losing or duplicating earlier items.
- `list-return` Return from an article to the originating category, item and position.
- `list-gutters` Touch the outer whitespace to page with overlapping content.
- `list-refresh` Pull down at the list top to refresh the active category.
- `list-states` Show loading, empty and failed states with recovery.

## How to get to it (user POV)

Open `/reader`, `/reader?tab=reading`, `/reader?tab=likes` or `/reader?page=2`. Legacy `tab=weekly` and `tab=novel` open 书刊. Repeat on `/e-reader` with the same query. Follow the [paired edition checks](../references/device-matrix.md#compare-reader-editions) for **阅读分类** in the bottom dock. After login open 账户 → 划线 at `/settings?view=highlights`; `/reader?tab=highlights&page=2` redirects there with the page preserved. Use 返回设置 and 首页. Search has its own [journey](search.md).

## Driving it with Orca

- **First load and browse.** With doctor passing, open `/reader` and `/reader?tab=reading` in fresh tabs against a production build serving `_shell.html`. Capture page errors from navigation; require one list header, working 搜索文章, and no React #418 hydration mismatch. Click 书刊 then the other category refs from fresh snapshots; check URL and `aria-current=page`. If source equals author, check one byline value.
- **Personal lists.** As a guest open `/reader?tab=likes` and `/settings?view=highlights`. Require a login prompt without saved rows. Check `/api/read?tab=likes` and `/api/read?tab=highlights` return 401. Sign in, return to each protected destination and verify its list or empty state.
- **Pages and states.** Scroll down until another page loads; record `a.item-link` titles and hrefs before and after. Earlier article identities remain without duplication. Article responses are cumulative prefixes, while highlight pages accumulate separately. Check pending/offline status, an available empty category and 浏览全部文章. For a failed initial load or refresh, restore connectivity and use 重试; for a failed next page use 加载失败，重试 and require existing items remain.
- **Return.** Record window offset, visible title and its viewport position; open that item, wait for readable detail, then use browser Back. Repeat with 文章导航 → 返回 and with a later-page item. Require the original category, identity and position. Repeat after a real visit longer than five minutes; retain timestamps. A clock override is diagnostic only.
- **Touch and layout.** At 393×844 mobile, use real touch on right then left outer whitespace and record overlapping visible lines. Use a real downward drag from the top and require refresh status followed by the same category. Measure narrow list/header/category bounds and horizontal overflow. Check pointer actions leave no focus outline and Tab restores the short focus line. Synthetic pointer events and reload do not prove gestures.

## Gotchas

List scroll uses `window`; measure the visible identity as well as its offset. Retention is for the live app session, not tab eviction or upstream reorder. Pagination requires enough seed articles. Fresh local D1 has no highlights; [create one](highlights.md) before claiming highlight pagination. Real touch input and an actual Silk runtime may be unavailable; report those gaps.
