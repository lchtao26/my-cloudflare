# Reading progress

Readers resume normal articles locally and signed-in readers can choose to sync a farther remote position.

## Sub-features

- `article-local-progress` Restore a normal article's local position and show list progress.
- `remote-progress` Offer a farther remote position without an automatic jump; sync or dismiss it.
- `progress-error` Report failed remote synchronization while local reading remains available.
- `progress-private` Avoid saving progress for public shares and remote requests for guests.

## How to get to it (user POV)

Open a normal `/r/{code}` article and scroll, leave, then reopen it. If another signed-in session has read farther, look for **其他设备的进度** above the bottom navigation. Choose **跳到 N%** or **留在这里**. Public shares have a progress line but no saved progress; see [sharing](sharing.md).

## Driving it with Orca

- **Local resume.** Signed out, inspect the actual scrollport and scroll `.reader-scroll` if nested. Record offset and visible text, leave with browser Back before the footer, then reopen through the UI and require the same visible text. Test reload separately. In the list check the reading indicator from 1% and 已读完 on completion. Check no remote progress requests occur for the guest.
- **Remote offer.** With opt-in local auth, migrated isolated D1 and two independent browser storage contexts, scroll session A farther and wait at least 1.5 seconds; inspect `reading_progress`. In session B stay behind by at least two percentage points and 40 scroll pixels, with dock visible, no hash or relocation. Check that the offer shows the rounded percentage from A. B must stay at its current position. Choose **留在这里** and verify B keeps its place. Advance A farther and reopen the article in B. Choose **跳到 N%** and check B reaches the new position. Reading backward must preserve the furthest stored position.
- **Header and failure.** Partway through, toggle the dock by tapping plain text. Check the track aligns with both text edges, the prompt floats above the dock, and only the track remains with dock hidden. Record the first visible paragraph’s screen position, scroll offset, viewport height, scroll height and progress fill before the remote response arrives. Require the same values after the offer appears, after hiding and showing the dock and after selecting **留在这里**. Repeat on a narrow phone in dark mode and on `/e-reader`. If remote sync fails, check **阅读进度暂未同步，重开文章时重试** and continued local reading. Restore service and reopen the article to check recovery.

## Gotchas

Local progress uses `eink-progress:{code}`; shares must create no such key and send no progress request. Signed-out denial does not prove successful sync. Isolated D1 disappears at cleanup; opt-in local auth and two separate storage contexts are required. No claim of cross-device sync follows from a single browser context.
