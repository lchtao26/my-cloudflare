# Authorization and saved state

Authorization enables favorites and private paragraph/progress tools. Favorites update Notion, while highlights and furthest reading progress use D1. Public reading remains available while signed out.

## Sub-features

- `auth-login`: six-digit PIN submits and creates a session.
- `auth-logout`: logout clears the session while keeping public reading available.
- `favorite-toggle`: favorite/unfavorite is reflected in the 收藏 category.
- `save-later`: the `/read/add-later/{code}` API adds an Instapaper bookmark when configured; current article UI has no 加入待读 control.
- `remote-progress`: newer remote progress is offered, only 同步 jumps, 忽略 dismisses.

## How to get to it (user POV)

Use the list's 登录 link or `/auth?next=/reader`; logout through `/logout`, which returns to `/reader`. Open article chrome and 文章操作 for 收藏. 收藏 is a category link. The remote-progress prompt appears on a normal article when another authorized session has progressed farther.

## Driving it with Orca

Preconditions:

- Login requires local PIN/session secrets: use the parent helper's `--with-auth --vars-file` launch. Default mode omits these secrets; its `/auth?next=/reader` returns unavailable. Do not guess a PIN or use example placeholders.
- Progress requires migrated isolated local D1 and two independent browser storage contexts for the remote offer. It does not update Notion. Highlights have the same local D1 boundary.
- Favorite success needs a disposable Notion seed or explicit permission with its original `已收藏` value independently recorded and safely restorable. Instapaper success needs separate credentials and disposable/restorable bookmark state; these are omitted by the helper. Keep all secrets out of evidence.

- **Login.** Navigate through 登录, snapshot empty `#pin`, and use Orca `fill --element <fresh-ref> --value-stdin` with the secret read by a local subprocess. Six digits should auto-submit once. Require `/reader` or the requested valid `/r/{code}` URL and a read-only `/api/session` result of true in that browser. Discard the raw fill output; save only action success, destination, and session boolean. `/read` is not a supported `next` destination.
- **Logout.** Navigate `/logout` as a user navigation; require `/reader` and session false. Reopen a public article and confirm it remains readable.
- **Favorites.** Open permitted article chrome → 文章操作 → 收藏, then enter 收藏 and reopen the saved item. Inspect Notion 已收藏 independently. Restore the exact original value and prove restoration with a fresh read; do not assume every seed began unstarred. Without that prerequisite, record the menu/route and leave success unproved.
- **Later.** Current article menu does not offer 加入待读. The API requires Instapaper credentials and adds a bookmark; any subsequent Notion ingestion is external to this app. Capture missing configuration as unreachable, without claiming the bookmark appears in the reader list or changing a Notion property. Successful bookmark creation needs a separately authorized restorable sandbox.
- **Progress.** In session A scroll farther and wait for the save; inspect local D1 `reading_progress`. In session B stay behind and open the same article. Require an offer without an automatic jump. Test 忽略, then a new farther position and 同步. Confirm rereading backward never reduces stored remote progress.
- **Progress header.** With session B partway through the article, tap plain text to hide and show the dock. Check that the track aligns with both text edges, the prompt sits above the scrollport and only the track remains when the dock hides. Compare the first visible paragraph relative to the scrollport, the scroll range and the filled fraction before and after toggling and choosing 忽略. Check a narrow phone, a Kindle viewport and dark mode.

## Gotchas

- Missing PIN/session configuration makes authorization unavailable, not a passing login test. The fresh baseline has no successful auth or saved-state seeds; opt-in local auth must be proved separately.
- Valid-format PIN attempts, including successful ones, share the five-per-15-minute limiter. Do not brute force around it.
- Local D1 writes disappear with the owned workspace. Notion and Instapaper are external; successful external writes require their own recorded restoration/cleanup.
- AI and favorites share authorization infrastructure; being able to read an article does not grant save permission.
- Choose local auth at launch and retain its launch/doctor/cleanup record; never modify a running baseline's credentials.
