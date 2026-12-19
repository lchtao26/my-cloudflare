# Personal wordbook

Signed-in readers save selected text with its sentence and source. The wordbook is private. A [read-only link](collection-links.md) grants access to its JSON separately.

## Sub-features

- `wordbook-save` Save selected text and its source without AI or an extra highlight.
- `wordbook-contexts` Keep distinct positions together and deduplicate retries.
- `wordbook-browse` Search by word, sentence or source and browse matches while signed in.
- `wordbook-speech` Use local speech only and stop playback on dismissal.
- `wordbook-remove` Confirm the word and total number of contexts before removing them all.

## How to get to it (user POV)

Sign in and choose **账户 → 生词本** in either edition. To save a word, select text, tap a saved mark or long-press a paragraph under `/e-reader` to open **专注摘录**. Choose **生词**.

## Driving it with Orca

1. As a guest, check settings have no wordbook. A same-origin `POST /api/wordbook` must return 401. Sign in and check a fresh list using the same method. Check the empty state and the original highlight and favorite state.
2. Choose **生词**. Check the spinner beside **生词本** and the message **关闭后仍会继续收录。** Verify **正在收录…** in the accessibility tree. On completion, check the number of new contexts. Verify only `save-word` was written. Interrupt a save and retry. Close during a pending save and verify completion does not reopen the book or affect the next selection. Read the list again to determine the outcome.
3. Repeat the same selection and check **该语境已收录**. Save another occurrence and check the total, same-paragraph neighbors, exact highlighted substring and source links. Verify disjoint ranges, fresh signed-in results, local D1 and the corresponding read-only collection. Favorites and highlights must stay unchanged.
4. Search by word, neighboring sentence, source and an absent term. Check the matching context appears first and the matched source survives **仅看生词**. Choose **显示原句**. With more than 20 entries, search for an unloaded word and check the spinner in the results area and the accessible status **正在查找…**. Test **加载更多**, failure and retry. Play a local voice and close during playback.
5. Filter to one source of a word with multiple contexts. Choose **移除** at the word heading. Verify the confirmation names the word and counts all its contexts. Cancel and refresh. Then remove only the test word and check a fresh signed-in read, its collection and D1 for orphaned contexts.

## Gotchas

The helper omits AI credentials. Record missing local voices separately. Keep selections and private records out of shared evidence. Never retain the credentialed URL.
