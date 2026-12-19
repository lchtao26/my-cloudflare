# Account settings

Guests can sign in. Signed-in readers can open their personal records and copy read-only collection links.

## Sub-features

- `account-settings` Show session status and the correct navigation for that session.
- `account-collections` Issue links only after a signed-in reader expands **只读链接** in either edition.
- `account-session-recovery` Recover from an offline or failed session lookup without exposing records.

## How to get to it (user POV)

Choose **账户** from a scrolled list. Check both `/settings` and `/e-reader/settings`. After login, open [划线](highlights.md), [生词本](wordbook.md) and **只读链接**. Use **首页** and browser Back to verify category, position and edition.

## Driving it with Orca

1. As a guest, require **访客** and no personal cards or link controls. Check neither the HTML nor its alternate links advertise collection URLs. Sign in and check **已登录** and both personal cards. Neither session offers an AI provider selector.
2. Check the links start collapsed with no issuance request. Expand **只读链接**. Check the spinner and the accessible status **正在获取链接…**. Require a same-origin `POST /api/collection-links`, a private no-store response, a warning that anyone with the link can read the whole collection, and three copy buttons. Check only the chosen row shows **已复制**. Compare the clipboard and issued URL in memory. Use the [collection checks](collection-links.md) for recipient reads.
3. If both copy methods fail, check **未复制，重试** and a selectable read-only field for the chosen row. Skip screenshots and snapshots while the field contains a link. Collapse the section and check the field disappears. Reopen and require a fresh request.
4. For issuance, check same-origin guest POST returns 401, missing or foreign Origin returns 403, and GET returns 405. A 401 offers **重新登录**. An unavailable signer returns 503 and offers **重试**. Check the HTTP status because several errors show **只读链接暂不可用。** Record simulated failures separately.
5. Open settings offline and check the reconnect message. Restore connectivity and check the session status. On a failed session lookup, require **无法确认登录状态** and **重试**. Check the personal cards remain hidden until a signed-in response arrives.

## Gotchas

For a deployed failure, record the page origin and the status of the issuance POST. On 503, check the allowed origins and signing configuration. Repeated logins cannot fix configuration errors. Reuse an existing session on that origin. [PIN attempts](authentication.md) share one limit across hosts. Stop on 429.

Never retain raw issuance responses, copied URLs, fallback fields or clipboard dumps. In local runs, use the exact origin from doctor for issuance and recipient reads. Use a separate browser profile to check guest behavior on that origin.
