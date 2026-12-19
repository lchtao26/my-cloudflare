# Account settings

Readers can inspect their session, reach public highlights and the wordbook and choose the AI service on this device.

## Sub-features

- `account-settings` Account shows session status and a highlights entry and returns to the reader.
- `account-session-recovery` An offline or failed session lookup shows its status and recovers on reconnect or retry.
- `account-ai-provider` Signed-in readers can select an available AI provider and retain the choice locally.

## How to get to it (user POV)

From the reader list choose 账户 to open `/settings`. 划线 opens the public highlights list. 单词本 opens the [public wordbook](wordbook.md). 首页 or browser Back returns to the list.

## Driving it with Orca

Preconditions: Pass doctor. For provider settings launch with local auth and sign in; the helper omits AI credentials. Use a fresh browser profile for the default provider. Do not record credentials or AI request bodies.

- **Account.** From a scrolled list open 账户; check 访客 or 已登录 and 划线 with its latest quote or empty hint. Return with 首页 and check category and position; repeat with browser Back.
- **Session recovery.** In a fresh tab, disable network before opening `/settings` and check 当前离线，联网后自动重试. Restore network and check the session status loads. For a failed session response at an isolated network boundary, check 无法确认登录状态 and 重试; restore the response, press 重试 and check status. Record a harness limitation if network control is unavailable.
- **Provider.** Signed in, open AI 服务. Check default 302.AI and disabled OpenAI in the helper. Press Escape and check focus returns to the toggle. In an authorized sandbox with OpenAI available, select it, reload and check the selection persists; when a saved choice becomes unavailable, check its warning and explicitly switch to 302.AI.

## Gotchas

- AI 服务 appears only after a successful signed-in session lookup. Provider preference is local to the device and is not proof of a successful model call.
- The highlights list has its own journey; login and logout have separate recipes.
