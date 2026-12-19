# Related articles

Readers find other articles using the current article's source and author or their own keywords.

## Sub-features

- `article-related` Search related articles, exclude the current article and follow a result.
- `related-states` Handle loading, empty, offline and failed searches with retry.
- `related-dismiss` Close the sheet without navigating.

## How to get to it (user POV)

Open a normal `/r/{code}` article and choose 相关文章 in 文章导航. Tap unmarked text to show the dock if hidden.

## Driving it with Orca

- **Find and open.** Open **相关文章**. With a source or author, expect results excluding the current article or **未找到其他相关文章。** When source and author match, require the default keyword and each byline to show that value once. Search for the current title and check the article remains excluded. Follow another result and check its title and body.
- **No keyword.** Clear the field. Check **按回车或点「搜索」** and no request for an empty query. Expect the same prompt when you open **相关文章** for an article with neither source nor author. Enter a keyword and submit.
- **Dismiss and layout.** Close with 关闭 or Escape and check the original article remains visible; reopen. Short results stay near the bottom, long results scroll above the bottom search field. Check narrow viewport and keyboard focus return.
- **Failure.** Observe loading, then take the browser context offline for a new search. Require the offline status and 重试; restore connectivity and retry. For a later-page failure keep existing results visible and use 加载失败，重试.

## Gotchas

Matching source/author and enough results depend on upstream seed content. Do not mock the app search endpoint for a claimed live proof. The current article may be the only match.
