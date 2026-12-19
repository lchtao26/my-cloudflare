# Favorites and later reading

Readers can save articles to Notion favorites. The separate later-reading endpoint can add an Instapaper bookmark when configured.

## Sub-features

- `favorite-toggle` The article dock changes the Notion favorite and the 收藏 category reflects it.
- `accidental-favorites` Highlight and later-reading routes do not accidentally submit favorites.
- `save-later` The later-reading API prepares and submits an Instapaper bookmark; the dock has no 加入待读 control.

## How to get to it (user POV)

Open a normal article and tap plain text to show its dock. Choose 收藏 or 取消收藏, then sign in to inspect the 收藏 category. `/read/favorite/{code}` is a separate confirmation route; `/read/add-later/{code}` is an API route.

## Driving it with Orca and HTTP

Preconditions: Pass doctor and use local auth where needed. Favorite writes update real Notion: require a disposable seed or explicit permission, an independently recorded original 已收藏 value and exact restoration. Instapaper writes need separate credentials and disposable or restorable bookmark state. The helper omits Instapaper credentials. Keep PINs, cookies and CSRF tokens out of evidence.

- **Guest prompt.** With auth configured but session false, verify the article hides saved favorite state and the list requires login. Tap 收藏 in the dock. Check 收藏验证 and choose 取消; entering a valid PIN may write to Notion.
- **Favorite write.** Without a safe seed, stop at the prompt and record the write as unreachable. Check pending state, failure and retry against a disposable target, with no duplicate writes. With a safe seed sign in, toggle the dock action and check 收藏 plus a fresh Notion 已收藏 read. Restore the original value and verify it by another fresh read.
- **Accidental favorites.** First run `node --test test/favorite.test.ts` and check the form guards. As guest and with a local session, open `/read/highlight/{code}` and `/read/add-later/{code}` as HTML; require a redirect to the article without a favorite form or favorite POST. Open `/read/favorite/{code}` and the same route with `?favorite=0`; both wait for explicit confirmation even after filling all six digits. Use synthetic digits only with outgoing favorite writes blocked. Do not submit without a restorable seed. `test/favorite.test.ts` covers the route guards separately.
- **Later.** Check the dock has no 加入待读. With a local session and `Accept: application/json`, GET `/read/add-later/{code}` to prepare the form. POST for an existing article with valid origin and CSRF token; without Instapaper credentials require 502 and 加入待读失败，请稍后再试。 Verify success only in a separately authorized restorable sandbox.

## Gotchas

- A denied guest action does not prove a successful save. Local D1 isolation does not isolate Notion or Instapaper.
- Notion ingestion of later bookmarks runs outside this app.
