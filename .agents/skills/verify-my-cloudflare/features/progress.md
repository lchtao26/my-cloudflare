# Reading progress

Readers resume normal articles locally and signed-in readers can choose to sync a farther remote position.

## Sub-features

- `article-local-progress` Restore a normal article's local position and show list progress.
- `remote-progress` Offer a farther remote position without an automatic jump; sync or dismiss it.
- `progress-error` Report failed remote synchronization while local reading remains available.
- `progress-private` Avoid saving progress for public shares and remote requests for guests.

## How to get to it (user POV)

Open a normal `/r/{code}` article and scroll, leave, then reopen it. A signed-in reader may see 同步 or 忽略 above the article when another authorized session has progressed farther. Public shares have a progress line but no saved progress; see [sharing](sharing.md).

## Driving it with Orca

- **Local resume.** Signed out, inspect the actual scrollport and scroll `.reader-scroll` if nested. Record offset and visible text, leave with browser Back before the footer, then reopen through the UI and require the same visible text. Test reload separately. In the list check the reading indicator from 1% and 已读完 on completion. Check no remote progress requests occur for the guest.
- **Remote offer.** With opt-in local auth, migrated isolated D1 and two independent browser storage contexts, scroll session A farther and wait at least 1.5 seconds; inspect `reading_progress`. In session B stay behind by at least two percentage points and 40 scroll pixels, with dock visible, no hash or relocation. Require an offer without a jump. Choose 忽略; advance A farther, reopen in B and choose 同步. Require the jump only on 同步 and confirm rereading backward never reduces the stored remote value.
- **Header and failure.** Partway through, toggle the dock by tapping plain text. Check the track aligns with both text edges, the prompt sits above the scrollport, and only the track remains with dock hidden. Compare first visible paragraph, scroll range and fill before and after toggling and 忽略 at narrow phone, Kindle viewport and dark mode. If remote sync fails, require 阅读进度暂未同步 and continued local reading; restore service and verify subsequent sync recovery.

## Gotchas

Local progress uses `eink-progress:{code}`; shares must create no such key and send no progress request. Signed-out denial does not prove successful sync. Isolated D1 disappears at cleanup; opt-in local auth and two separate storage contexts are required. No claim of cross-device sync follows from a single browser context.
