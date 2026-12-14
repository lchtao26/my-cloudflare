# Authorization and saved state

Anyone can read articles and view highlights. Sign in for Zen, highlight edits, favorites and progress sync. Favorites update Notion. D1 stores highlights and the furthest reading position.

## Sub-features

- `auth-login`: six-digit PIN submits and creates a session.
- `auth-logout`: logout clears the session while keeping public reading available.
- `favorite-toggle`: favorite/unfavorite is reflected in the 收藏 category.
- `save-later`: the `/read/add-later/{code}` API adds an Instapaper bookmark when configured; current article UI has no 加入待读 control.
- `remote-progress`: newer remote progress is offered, only 同步 jumps, 忽略 dismisses.

## How to get to it (user POV)

Choose 登录 on the list or visit `/auth?next=/reader`. Open 账户 to reach `/settings`. To sign out, choose 退出登录 and then 确认退出. Use the article dock to change 收藏 and the 收藏 category to find saved articles. The remote-progress prompt appears on a normal article when another authorized session has progressed farther.

## Driving it with Orca

Preconditions:

- Login requires local PIN/session secrets: use the parent helper's `--with-auth --vars-file` launch. Default mode omits these secrets; its `/auth?next=/reader` returns unavailable. Do not guess a PIN or use example placeholders.
- Progress requires migrated isolated local D1 and two independent browser storage contexts for the remote offer. It does not update Notion. Highlights have the same local D1 boundary.
- Favorite success needs a disposable Notion seed or explicit permission with its original `已收藏` value independently recorded and safely restorable. Instapaper success needs separate credentials and disposable/restorable bookmark state; these are omitted by the helper. Keep all secrets out of evidence.

- **Login.** Navigate through 登录, snapshot empty `#pin`, and use Orca `fill --element <fresh-ref> --value-stdin` with the secret read by a local subprocess. Six digits should auto-submit once. Require the requested destination (`/reader`, `/settings` or a valid `/r/{code}`) and a read-only `/api/session` result of true in that browser. Discard the raw fill output; save only action success, destination, and session boolean. `/read` is not a supported `next` destination.
- **Account settings.** Open 账户 from a scrolled list. Check that `/settings` shows the selected AI service and 此设备已登录. The helper omits AI credentials, so OpenAI should be unavailable. Return using 首页 and check the category and position. Repeat with browser Back.
- **Logout.** Choose 退出登录, then 取消. Check that the session is still active. Choose 退出登录 again and confirm with 确认退出. Require `/reader` and session false. Test direct navigation to `/logout` separately. Reopen a public article and confirm it remains readable.
- **Favorites.** With local auth configured, start signed out and tap 收藏 or 取消收藏 in the article dock. Check for 收藏验证 and choose 取消. Entering a valid PIN here can change Notion.
- **Favorite write.** Without a safe seed, stop at the prompt and leave the write unproved. Otherwise sign in and toggle 收藏 from the dock. Check the 收藏 category and the Notion 已收藏 property against the expected state. Restore the exact original value and verify it with a fresh read.
- **Later.** The dock has no 加入待读 button. With local auth and no Instapaper credentials, a signed-in JSON GET to `/read/add-later/{code}` prepares the form. An authenticated POST with a valid origin and CSRF token for an existing article returns 502 and the message `加入待读失败，请稍后再试。`. Keep the token out of evidence. Verify a successful bookmark only in a separately authorized, restorable sandbox. Notion ingestion runs outside this app.
- **Progress.** In session A scroll farther and wait for the save; inspect local D1 `reading_progress`. In session B stay behind and open the same article. Require an offer without an automatic jump. Test 忽略, then a new farther position and 同步. Confirm rereading backward never reduces stored remote progress.
- **Progress header.** With session B partway through the article, tap plain text to hide and show the dock. Check that the track aligns with both text edges, the prompt sits above the scrollport and only the track remains when the dock hides. Compare the first visible paragraph relative to the scrollport, the scroll range and the filled fraction before and after toggling and choosing 忽略. Check a narrow phone, a Kindle viewport and dark mode.

## Gotchas

- Missing PIN/session configuration makes authorization unavailable, not a passing login test. The fresh baseline has no successful auth or saved-state seeds; opt-in local auth must be proved separately.
- Valid-format PIN attempts, including successful ones, share the five-per-15-minute limiter. Do not brute force around it.
- Local D1 writes disappear with the owned workspace. Notion and Instapaper are external; successful external writes require their own recorded restoration/cleanup.
- AI and favorites share authorization infrastructure; being able to read an article does not grant save permission.
- Choose local auth at launch and retain its launch/doctor/cleanup record; never modify a running baseline's credentials.
