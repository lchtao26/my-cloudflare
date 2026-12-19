# Related articles

Readers find other articles using the current article's source and author or their own keywords.

## Sub-features

- `article-related` Search related articles, exclude the current article and follow a result.
- `related-states` Handle loading, empty, offline and failed searches with retry.
- `related-dismiss` Close the sheet without navigating.

## How to get to it (user POV)

Open a normal `/r/{code}` article and choose 相关文章 in 文章导航. Tap unmarked text to show the dock if hidden.

## Driving it with Orca

- **Find and open.** With doctor passing, open 相关文章 and wait for results or an explicit empty state. The initial results exclude the current article. When source and author match, require the default keyword and each byline to show that value once. Replace keywords with the current title and submit; the current code remains excluded, and no match shows 未找到其他相关文章。 Follow a different result and require its title and body.
- **Dismiss and layout.** Close with 关闭 or Escape and check the original article remains visible; reopen. Short results stay near the bottom, long results scroll above the bottom search field. Check narrow viewport and keyboard focus return.
- **Failure.** Observe loading, then take the browser context offline for a new search. Require the offline status and 重试; restore connectivity and retry. For a later-page failure keep existing results visible and use 加载失败，重试.

## Gotchas

Matching source/author and enough results depend on upstream seed content. Do not mock the app search endpoint for a claimed live proof. The current article may be the only match.
