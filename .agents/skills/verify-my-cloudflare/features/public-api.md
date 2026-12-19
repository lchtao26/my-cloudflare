# Public favorites, highlights and wordbook APIs

Public clients can page through favorite articles, highlights and saved words without signing in.

## Sub-features

- `public-api-favorites` The favorites endpoint returns public article summaries with cursor pagination.
- `public-api-highlights` The highlights endpoint returns public quotes and article summaries with cursor pagination.
- `public-api-wordbook` The reader HTML advertises the wordbook JSON link. Check descending updatedAt and id, first sentence and source, and contexts with public share links. Check the selected substring at each known offset. A legacy position can be null. New words have no generated gloss or translation.
- `public-api-errors` Missing configuration and invalid requests return explicit uncached errors.

## How to get to it (user POV)

Request `/api/public/favorites`, `/api/public/highlights` or `/api/public/wordbook` over HTTP. Follow each response's `nextCursor` using the same endpoint until `hasMore` is false. These endpoints are separate from RSS and the reader UI.

## Driving it with HTTP

Use the [built Worker](../SKILL.md#built-worker-for-a-complete-pass). Pass doctor and check `built: true`. Baseline omits `FAVORITE_SESSION_SECRET`, so valid requests return 503. A configured local run needs the secret, Notion token and excerpt data source; favorites also need the favorites view, highlights need local D1. The wordbook needs only local D1, the session secret and a public origin. Check the HTML alternate link against its URL. Use seeded data with more than one page to prove pagination; local D1 starts empty. Keep tokens, cookies and private data out of evidence. Record counts and field names. The first request can use `curl -sS -i "$VERIFY_BASE/api/public/favorites?limit=1"` with output piped to a local parser. Do not store cursor values.

- **Unconfigured.** In baseline GET all three endpoints. Require 503, JSON error and `Cache-Control: no-store`; record configured results as unproved in that run.
- **Configured pages.** With the prerequisites present, GET each endpoint with `?limit=1`. Record status, JSON shape (`items`, `hasMore`, `nextCursor`), content type and cache headers. If `hasMore` is true, URL-encode the returned cursor and request the next page on the same endpoint; compare item identities and continue to the final null cursor. Omit the limit on subsequent pages to use the default page size. Use canonical order with cursor before any non-default limit. For a noncanonical URL check the HTTP 308 and its canonical Location. Send the returned ETag with If-None-Match. An unchanged representation returns 304. A new upstream nextCursor can change the response even if the article fields match. For 200 compare both the new ETag and the full response in memory. Follow a returned `shareUrl` to its public article. Check only public fields appear. If there is no second page, record pagination as unreachable for that seed.
- **Request handling.** Check HEAD returns the GET status and cache policy without a body, OPTIONS advertises supported methods, and an invalid limit or cursor returns 400 with `no-store`. Check a non-GET method returns 405. Preserve sanitized response headers and bodies.

## Gotchas

- The default public origin can differ from the local Worker; inspect `shareUrl` without assuming localhost. Do not expose private article or highlight content in shared evidence.
- Public API cache lifetimes differ from reader and RSS caches. Fresh local highlights may be empty; an empty response does not prove pagination.
