# RSS and images

Subscribers read book recommendations, excerpt links, and Instapaper bookmarks in RSS readers; image proxies keep published image URLs stable.

## Sub-features

- `books-rss` `/book.xml` includes book metadata and optional cover proxy links.
- `excerpts-rss` `/read.xml` includes titles and normal article links with optional first-image previews and without embedded article prose.
- `instapaper-rss` `/read/later.xml` exposes the configured bookmark folder and limit.
- `image-proxies` `/book/p/{pageId}` and `/read/p/{pageId}/{blockId}` return image bytes.

## How to get to it (user POV)

With JavaScript disabled, follow 阅读节选 RSS to `/read.xml`. Alternatively subscribe using the feed URL, open an item link in the browser, and load images referenced in rendered content. Instapaper supports `limit` and `folder_id` URL parameters. Feed URLs are public even while reading progress is protected.

## Driving it with Orca and HTTP

Preconditions:

- Doctor passes. Book journeys require accessible populated book data; covers/images need actual seeded files. The helper omits all four Instapaper credentials even with `--with-auth`. Successful bookmark feeds require a separately configured sandbox.

- **Excerpt feed.** Run `curl --fail --silent --show-error --dump-header "$VERIFY_EVIDENCE/read-feed.headers" "$VERIFY_BASE/read.xml" --output "$VERIFY_EVIDENCE/read-feed.xml"`. Parse XML using Python `xml.etree.ElementTree`; require an RSS MIME type and a channel with 1–30 items, each with title, GUID, `/r/` link, and no embedded article prose. A description may contain exactly one image preview; parse it as an image element and verify its URL. Open an actual item URL in the owned browser using `orca goto`, snapshot, and wait for the client to render its article heading and nonempty body. In original mode compare the original title.
- **Book feed.** Capture `/book.xml` using the same curl pattern with separate files. Require 1–30 items with title/link/GUID and description metadata. Check the seed's author/summary/source and optional proxied cover. Do not demand cover markup for a coverless seed.
- **Images.** Check the two proxies separately. Extract a `/book/p/` cover from the book feed and a `/read/p/` image from an excerpt feed or article. A direct external preview does not exercise the excerpt proxy. Fetch each local path with curl and save the headers and image bytes. Require successful image Content-Type and decodable pixels. A rendered broken-image icon is failure. If a seed is missing, record which proxy remains unverified.
- **Instapaper.** Fetch `/read/later.xml?limit=25` and repeat with `&folder_id=archive`. On the local Worker, omit `--fail` so curl retains the error body. Expect 503 and `Cache-Control: no-store`. Record successful retrieval as unreachable. In a configured sandbox, verify the bookmark titles, links, requested folder, limit and `no-store` header.

## Gotchas

- Book feeds, excerpt feeds, image bytes, ordinary article lists and share pages can cache for five minutes. Check that ordinary article API responses use no-store. The Instapaper feed does not. Personalized data and mutations use no-store. Capture headers instead of inferring freshness from a changed UI.
- Old `/book/rss` and `/read/{code}` routes are not supported entry points.
- Feed/cache requests may contact upstream services. This is a real read path, not an offline/dry-run guarantee.
- Never publish private Instapaper feed bodies or credentials as evidence.
