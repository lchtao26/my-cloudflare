# Account settings

Readers can inspect their session and reach public highlights and the wordbook.

## Sub-features

- `account-settings` Account shows session status and a highlights entry and returns to the reader.
- `account-collections` Both editions list public wordbook, highlights and favorites links and can copy their addresses.
- `account-session-recovery` An offline or failed session lookup shows its status and recovers on reconnect or retry.

## How to get to it (user POV)

From the reader list choose 账户 to open `/settings`. 划线 opens the public highlights list. 生词本 opens the [public wordbook](wordbook.md). 首页 or browser Back returns to the list.

## Driving it with Orca

Preconditions: Pass doctor. Check both a visitor and a signed-in session. The [AI routing checks](explanation.md) run separately.

- **Account.** From a scrolled list open 账户; check 访客 or 已登录 and 划线 with its latest quote or empty hint. Neither session should show an AI provider selector. Return with 首页 and check category and position; repeat with browser Back.
- **Collections.** Check each link against the HTML alternate link and the [public endpoint](public-api.md). Copy each URL. Deny clipboard access and verify the link remains usable. Repeat on `/e-reader/settings` and check that opening the cards preserves the edition.
- **Session recovery.** In a fresh tab, disable network before opening `/settings` and check 当前离线，联网后自动重试. Restore network and check the session status loads. For a failed session response at an isolated network boundary, check 无法确认登录状态 and 重试; restore the response, press 重试 and check status. Record a harness limitation if network control is unavailable.

## Gotchas

- The highlights list has its own journey; login and logout have separate recipes.
