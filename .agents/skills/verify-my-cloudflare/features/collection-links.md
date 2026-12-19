# Read-only collection links

Each link grants access to one complete collection. The request format is `GET /api/collections/{scope}?key={credential}`. Recipients can read without a browser session. Treat the entire URL as a credential.

## Sub-features

- `collection-links-favorites` Read favorite article summaries and page through them with the favorites link.
- `collection-links-highlights` Read saved quotes and article summaries with the highlights link.
- `collection-links-wordbook` Read words and their contexts with the wordbook link.
- `collection-links-errors` Reject missing, invalid and wrong-collection keys without returning data or redirecting.

## How to get to it (user POV)

Sign in and expand **账户 → 只读链接**. Use the copy button for 生词本, 划线 or 收藏. See the [account checks](account.md) for issuance and copy failures.

## Driving it with HTTP

Use the [built Worker](../SKILL.md#built-worker-for-a-complete-pass) on the exact origin in `doctor.json`. Keep credentials and response data in memory. Use a client with request logging, tracing and redirects disabled. Never put a link in a command line, browser history, screenshot or transcript. Report only the origin, route without its query, status, counts, field names and comparison results.

1. Confirm the retired paths at `/api/public/{scope}` return 410 without a redirect, including with a synthetic key. On a signed-out baseline, GET and HEAD each bare path at `/api/collections/favorites`, `/api/collections/highlights` and `/api/collections/wordbook`. Expect 403, no collection data and no redirect. Repeat with a signed-in session. Cookies alone never authorize these paths.
2. With `--with-auth`, use [settings](account.md) to obtain the links. Check that the origin matches the run and each path has exactly one `key` query parameter. Use each URL unchanged for a GET without cookies or authorization headers. Expect 200 JSON with `items`, `hasMore` and `nextCursor`. Check HEAD has the same status and no body. Verify `Cache-Control: private, no-store`, `Cloudflare-CDN-Cache-Control: no-store` and `Referrer-Policy: no-referrer` on successes and failures.
3. Append `&limit=1` to a valid link. For each subsequent page keep the original key and set `cursor` to the returned value. Compare identities until the final null cursor. Require no redirect when query order changes. Repeat a stable read with its ETag in `If-None-Match` and expect 304. Record missing pagination evidence when the seed has fewer than two rows.
4. Compare each collection to a fresh signed-in read. For words, check descending update time and ID, selected substrings at known offsets, and the source of each context. Legacy positions can be null. Open a returned article `shareUrl` separately and verify it carries no collection key.
5. Substitute another collection's key or an invalid key and expect 403. Expect 400 for duplicate keys, invalid limits, malformed cursors and a supplied `X-Forwarded-Host` on the built Worker. Check POST returns 405 and OPTIONS returns 204 with GET, HEAD and OPTIONS.

For a deployment check, follow the [session precautions](account.md#gotchas). Report `https://chui.dev` and `https://my-cloudflare.lichcode.workers.dev` separately. Verify that each origin issues links to itself. Keep untested origins marked unverified. In local Worker tests with disposable credentials, check each link works on its issuing origin and returns 403 on the other origin. Never send a production key to a different host.

## Gotchas

The baseline has no link secret. A missing key still returns 403 before data-source checks. A valid key with an unavailable backing service can produce 503. Local D1 starts empty. Create disposable words and highlights before checking their contents. Every authenticated launch generates a new secret and invalidates links from earlier runs on that origin.
