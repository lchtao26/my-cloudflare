---
name: verify-my-cloudflare
description: Verify my-cloudflare's reader web UI, RSS, image proxies and read-only collection links with an isolated local Worker, Orca browser actions, and retained evidence. Use for reading-list navigation, article return positions, paragraph controls, saved-state prerequisites, and feed behavior.
---

# Verify my-cloudflare

Primary surface is the `/reader` web reader. Secondary surfaces are RSS, image proxies, key-protected favorites, highlights and wordbook APIs, and authenticated reader actions. Read [features/README.md](features/README.md) and the relevant feature recipe before driving.

## Launch

Run from the repository root. Requirements are Node/npm, Python 3, `lsof`, Orca CLI, installed dependencies (`npm ci`), and a valid `NOTION_TOKEN` in the environment or ignored `.dev.vars`. The Notion integration must have access to the data sources/views in `wrangler.jsonc`, with at least one published article containing an ID and readable body. This is external seed data, not something the helper creates. Missing credentials, empty/inaccessible views, or upstream outages are startup failures; report them rather than substituting an empty screen.

```sh
VERIFY_SCRIPT="$PWD/.agents/skills/verify-my-cloudflare/scripts/verify.py"
VERIFY_EVIDENCE=$(mktemp -d /tmp/my-cloudflare-proof.XXXXXX)
python3 "$VERIFY_SCRIPT" launch --evidence "$VERIFY_EVIDENCE" --port 8799
```

The helper snapshots tracked working-tree files into its own temporary workspace, symlinks installed dependencies, uses a separate Vite cache, copies only `NOTION_TOKEN` by default, disables server Sentry, and runs:

```sh
npx wrangler d1 migrations apply HIGHLIGHTS_DB --local --config wrangler.jsonc
npm run dev -- --config vite.verify.config.ts --host 127.0.0.1 --port 8799 --strictPort
```

Those commands run **inside the temporary workspace**, not the user's checkout. The generated Vite config only sets its own dependency cache. All D1 migrations including `0006_wordbook_contexts.sql` run on an empty local database. No remote migration, deployment, secret update, or Notion seed write occurs. The baseline serves real Notion content; it is not an offline fixture.

Readiness is the helper's `healthy: true`, not Vite's log line. It requires the `/reader` HTML shell, usable `/api/read`, a nonempty article body from `/api/r/{code}`, and an anonymous signed-out `/api/session`. `/read` is not the UI route. Record the returned code; do not hardcode a production article ID. Source revision and content digest are in `run.json` and `doctor.json`.

One long-lived instance is driven serially. Port conflicts fail before launch; use `--port 8800` for a second isolated run. Each run owns its workspace, local D1, Durable Object state, Vite cache, browser tab, and evidence directory. Do not drive or stop an existing port-8787 development instance. Untracked product files are omitted by default. Check `git ls-files --others --exclude-standard src/` before launch. If a required new module is missing, use a temporary index to include only that reviewed file. Run the following from the repository root in place of the normal launch, adjusting the path and launch options to match the checkout. Keep the real index untouched.

```sh
(
  set -e
  snapshot=$(mktemp -d)
  trap 'rm "$snapshot/index"; rmdir "$snapshot"' EXIT
  export GIT_INDEX_FILE="$snapshot/index"
  git read-tree HEAD
  git add -N -- src/server/collection-links.ts
  git ls-files --error-unmatch src/server/collection-links.ts
  python3 "$VERIFY_SCRIPT" launch --evidence "$VERIFY_EVIDENCE" --port 8799
)
```

Check `run.json` for that source path. Restart after source changes because this is a snapshot, not checkout HMR.

The baseline omits session, collection, Instapaper and AI credentials. Guests can still read ordinary articles and share pages. Check that personal reads and writes require login and each collection GET requires its own key. No Notion PATCH is issued by baseline journeys. Confirm signed-out state and action responses when testing denial; a mode name alone is not proof.

For authorized local login, paragraph tools, and local D1 progress/highlight verification, opt in at launch:

```sh
python3 "$VERIFY_SCRIPT" launch --evidence "$VERIFY_EVIDENCE" --port 8799 --vars-file /path/to/ignored/local.vars --with-auth
```

Only `NOTION_TOKEN`, `FAVORITE_PIN` (six ASCII digits), and `FAVORITE_SESSION_SECRET` (at least 32 characters) can come from the environment or vars file. Environment values take precedence. With `--with-auth` the helper generates a fresh temporary `COLLECTION_LINK_SECRET` and ignores any supplied value. It sets `PUBLIC_ORIGIN` to the run’s exact loopback base in both development and built modes. Without `--with-auth`, only the Notion token is copied. If no local auth values exist, an authorized run may generate temporary random values in a mode-0600 file outside evidence, then delete it at teardown. Never use example placeholders. The helper copies credentials only into its private temporary workspace, never `run.json` or `doctor.json`. Restart to change configuration. Doctor checks an anonymous request. A new tab can inherit a browser session, even on a different port.

Login does not authorize arbitrary external writes. Highlights and progress use isolated local D1; favorites update Notion `已收藏`. Test favorites only with a disposable seed or explicit permission plus an independently recorded original value, a fresh-read check, and exact restoration before finishing. Otherwise report the attempted route and prerequisite as `verified-unreachable`. Instapaper writes need their own disposable/restorable bookmark state; the helper never copies Instapaper or AI secrets. With local auth, verify the [unavailable explanation and excerpt copy](features/explanation.md) without a model call.

### Built Worker for a complete pass

Use `--built` for read-only links and production shell checks. The development adapter strips the matching `X-Forwarded-Host` that Vite adds. Use the built Worker to verify that production rejects this header with HTTP 400. In the temporary index example above, add `--built` to the launch command and add the local auth flags when needed.

```sh
VERIFY_EVIDENCE=$(mktemp -d /tmp/my-cloudflare-built.XXXXXX)
python3 "$VERIFY_SCRIPT" launch --built --evidence "$VERIFY_EVIDENCE" --port 8799
python3 "$VERIFY_SCRIPT" doctor --evidence "$VERIFY_EVIDENCE"
```

This runs the same local migrations, builds in the snapshot, disables the generated server Sentry setting and serves the generated Worker and assets via local Wrangler with the same D1 state. Expect `built: true` in doctor. Use a fresh evidence directory per launch. After the signed-out baseline, clean up before launching with local auth. Follow the [collection checks](features/collection-links.md). A bare collection URL returns 403 even with a session. Sign in and expand **账户 → 只读链接** to issue links with a same-origin `POST /api/collection-links`. A built Worker is local and does not establish production edge cache behavior.

## Doctor

Before the first drive, after any failed drive, and whenever the instance behaves unexpectedly:

```sh
python3 "$VERIFY_SCRIPT" doctor --evidence "$VERIFY_EVIDENCE"
```

This read-only check verifies process start identity, that all port listeners belong to the owned process group, the copied source digest, the UI shell, real list/article readability, list response cache headers, and anonymous signed-out status. It writes `doctor.json` without credentials. If the process is healthy but UI state is wedged, navigate the owned tab to `/reader`; if still surprising, clean up and launch a fresh run. Do not continue driving stale refs or a failed instance.

## Drive

Use the installed `orca-cli` skill for the current CLI/browser guide. Commands below were proved with `orca` on this host; resolve the configured executable through that skill if different. Open a new task-owned tab and retain its `browserPageId` as `VERIFY_PAGE`; pass it to every subsequent command. Derive `VERIFY_BASE` from `doctor.json`.

```sh
VERIFY_BASE=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["base"])' "$VERIFY_EVIDENCE/doctor.json")
orca tab create --url "$VERIFY_BASE/reader" --json > "$VERIFY_EVIDENCE/tab.json"
VERIFY_PAGE=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["result"]["browserPageId"])' "$VERIFY_EVIDENCE/tab.json")
orca viewport --page "$VERIFY_PAGE" --width 393 --height 844 --mobile --json
orca snapshot --page "$VERIFY_PAGE" --json > "$VERIFY_EVIDENCE/before.json"
```

Check the session in the owned tab before any protected action. For a guest journey, require `false`. Orca may serialize the value as the string `"false"`. Compare the value explicitly before continuing.

```sh
orca eval --page "$VERIFY_PAGE" --expression "fetch('/api/session').then(r => r.json()).then(s => s.authenticated)" --json
```

If a previous login is active, leave it intact. Use a fresh browser profile on the exact loopback origin from doctor. A different hostname cannot issue or use links for that origin. Check the session again and keep that origin throughout the journey.

Wait for requested content after navigation, then use snapshot refs for actual `click`, `fill`, and `scroll` commands. New snapshots supply new refs after navigation. Useful handles are `nav[aria-label="阅读分类"]`, `a.item-link[data-code]`, `.read-list`, `.reader-scroll`, `nav[aria-label="文章导航"]`, `#pin`, `[data-paragraph]`, and the bottom 搜索文章 button. After login open **账户 → 划线** or **账户 → 生词本** for personal records. On a normal article a guest uses native selection. With local auth and highlights enabled, keyboard focus on a nonempty `[data-paragraph][tabindex="0"]` followed by Enter opens 专注摘录. For long press, open `/e-reader` directly. The URL prefix alone selects the edition, regardless of user agent. Tap unmarked article text to show the bottom dock. It offers 返回, 相关文章, 收藏 or 取消收藏, and 分享. Articles with both versions also offer 阅读模式.

List window scrolling and article scrolling differ. Inspect `.reader-scroll` client/scroll height: ordinarily it is the detail scrollport, with a window fallback when actual layout does not constrain it. For a nested detail use `orca exec --page "$VERIFY_PAGE" --command "scroll down 500 --selector .reader-scroll" --json`. Inspect the correct offset after the action. Use `orca eval` for read-only geometry/visible-state assertions, not to set query caches, manufacture articles, authenticate, or dispatch synthetic app events as proof.

Touch gutter paging requires mobile viewport **and real browser touch input**. A mouse click or manually dispatched PointerEvent is not proof. Read the current browser guide for touch-capable controls; if the harness cannot generate the gesture, record that specific drive gap. Never silently substitute ordinary scrolling.

## Evidence

Follow the [interaction states](references/interaction-states.md), [device matrix](references/device-matrix.md) and [coverage rules](references/evidence.md). Link each observed result to its [journey](features/README.md).

Store proof outside the checkout, in `VERIFY_EVIDENCE`. Authenticated runs discard server output and Wrangler debug logs because these can contain credentialed URLs. Never capture a collection query, response with keys, raw clipboard content or manual-copy field. For these steps keep only the path without its query, status, counts and comparison results. For ordinary journeys keep the starting URL/state, action commands and their outputs, resulting URL/state, an ARIA snapshot, and a screenshot. Save `orca click/scroll` JSON outputs as the action record. `orca screenshot --page "$VERIFY_PAGE" --json` returns an artifact path; copy that actual PNG into the evidence directory before closing the tab. Use the returned path rather than assuming a screenshot flag. Inspect the copied PNG.

Assert the full user path. For list return, record the visible article identity and viewport offset before opening it, then both after tapping 返回. Repeat with browser Back. A numeric offset alone can match while a different page's content is displayed. For mutations, verify a fresh read of saved state and the corresponding local D1 row or permitted Notion property. For feeds, capture status, content type, XML, and item links. Do not store cookies, CSRF tokens, PINs, API keys, or full authorization headers in evidence. Never dump AI configuration or direct-mode network bodies. Check status codes and visible output only. Supply PIN with Orca `fill --value-stdin`, and retain only sanitized action success plus the resulting URL/session boolean; never retain the filled field, raw fill response, or an auth-page screenshot containing the value. Real article content can be private; keep artifacts local unless sharing them is explicitly requested.

A signed-out request can prove denial but cannot prove a successful save. Do not replace user paths with unit tests or private state setters. Mock only a deliberately isolated external service boundary; do not mock the app's own `/api/read` or `/api/r/` responses for a claimed UI proof. The baseline uses no mocks. It does not prove auth success, Notion writes, Instapaper, AI billing/results, cross-device sync, a fresh browser process restoring cached list data, or deployment behavior.

Write concise `notes.md` with feature IDs exercised, actions, observed results, and exact unreachable prerequisites/routes. A maintenance pass must cover every mapped feature at least once from source and live; individual unavailable journeys remain explicitly unproved. Report opt-in local-auth results separately from the signed-out baseline.

## Cleanup

After the final drive, including every failed attempt's useful diagnostics, close **only** the task-owned browser tab, then stop the owned process group and remove its workspace:

```sh
orca tab close --page "$VERIFY_PAGE" --json
python3 "$VERIFY_SCRIPT" cleanup --evidence "$VERIFY_EVIDENCE"
```

Launch failures automatically run cleanup. Inspect startup-check.txt and the available build and migration logs. Cleanup validates process identity and never kills by process name. If the leader identity is lost while children remain, it refuses to signal and names the residue; inspect `run.json` and stop only the recorded run's children. Repeated cleanup is allowed. Do not remove the checkout's `.wrangler`, `.dev.vars`, other tabs, or other servers.

Finally check `run.json` says `stopped: true`, its workspace is absent, the chosen port is no longer listening, and the copied PNG, snapshots, action outputs, and `notes.md` still exist. Evidence survives cleanup.

## Helpers

Run the map check from the repository root. Supply a directory with [claims and proof](references/evidence.md) to generate a self-contained local album. Review gaps and inspect the images before sharing. The checker validates structure and evidence paths. It does not drive the app or decide outcomes.

```sh
python3 .agents/skills/verify-my-cloudflare/scripts/report.py
python3 .agents/skills/verify-my-cloudflare/scripts/report.py --evidence "$VERIFY_EVIDENCE"
```

The executable `scripts/verify.py` has three commands, all shown above: `launch`, `doctor`, and `cleanup`. `--evidence` is required; `launch --port` defaults to 8799 and refuses 8787. `launch --vars-file` defaults to the checkout's `.dev.vars`; `--with-auth` enables local authentication and a temporary collection secret. It uses only the Python standard library and repo-installed npm tools. No helper deploys or installs dependencies. Use `/maintain-verification-skill` to update this map as the app changes.
