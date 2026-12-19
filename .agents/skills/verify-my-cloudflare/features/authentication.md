# Authentication

Readers can sign in with a six-digit PIN and sign out without losing access to public articles.

## Sub-features

- `auth-login` Six-digit PIN login creates a session and returns to the requested destination.
- `auth-errors` Unavailable configuration and incorrect PINs produce actionable errors.
- `auth-logout` Canceling logout keeps the session; confirming clears it.

## How to get to it (user POV)

Choose 登录 on the list or 账户, or open `/auth?next=/reader`. Account settings at `/settings` contains 退出登录. Public articles remain readable after logout.

## Driving it with Orca

Preconditions: Pass doctor and check `/api/session` in the owned tab. For successful login launch with `--with-auth --vars-file` and a private local PIN; baseline omits auth configuration. Keep PIN, cookies and tokens out of evidence.

- **Unavailable.** In baseline open `/auth?next=/reader`; confirm login is unavailable and session remains false. Record success as unreachable in this mode.
- **Login.** With local auth open 登录. Check empty `#pin`, six dots and 数字键盘. Tap one unrelated digit, 删除一位, then 取消 and check the destination. Reopen and fill `#pin` using Orca `fill --value-stdin` from a local secret source; six digits auto-submit once. Check the requested `/reader`, `/settings` or `/r/{code}` destination and `/api/session` true. Save sanitized success and session boolean only.
- **Error.** In a fresh local auth run submit one deliberately incorrect six-digit PIN and check 密码不正确 and the invalid field; then use the actual local PIN to verify recovery. Valid-format attempts share a five-per-15-minute limit; count attempts across contexts, reuse the signed-in session and stop on 429. Record the blocked branch separately.
- **Logout.** In 账户 choose 退出登录 then 取消 and check session remains true. Repeat and choose 确认退出; require `/reader` and session false. After logout check that Back cannot reveal saved records or link controls. Check direct `/logout`, then open an ordinary article and a public share.

## Gotchas

- `/read` is not a supported `next` destination. Never retain a PIN-filled snapshot, screenshot or raw fill response.
- A new tab can inherit a session; use a fresh browser profile on the same origin for a guest.
