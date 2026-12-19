# Public wordbook

Anyone can read the public wordbook. Signed-in readers publish selected text and nearby sentences by choosing 生词.

## Sub-features

- `wordbook-save` saves verified text, its sentence and source without an AI request or a new highlight.
- `wordbook-contexts` keeps distinct positions together and deduplicates retries.
- `wordbook-browse` lets visitors search, expand a word, hide previews and follow public sources.
- `wordbook-speech` uses local speech only and stops on dismissal.
- `wordbook-remove` requires authentication and confirmation before deleting a word and all its contexts.

## How to get to it (user POV)

Choose 账户 → 生词本 in either edition. To save, sign in and select text, tap a saved mark, or long-press a paragraph under `/e-reader` to open 专注摘录. Check that the toolbar has one row of actions with no visible notice. The accessible description of 生词 identifies the public save.

## Driving it with Orca

Use local auth and isolated D1. Record the initial list, highlights and favorite state. Capture the selection, 正在收录, success and a fresh read. Check the only write is save-word. Interrupt a save, retry, then close during a pending save and check that completion does not reopen the dialog. Closing the book should restore the prior selection in 专注摘录.

Repeat the same selection. Check 该语境已收录. Select another occurrence and check one word with both contexts in the [public API](public-api.md). Verify same-paragraph neighbors, source links, the selected substring and independent noncontiguous ranges. Confirm favorites and highlights are unchanged.

In an anonymous profile search by word, neighboring sentence, source and an absent term. Try 仅看生词, 显示原句 and the source link. With more than 20 entries search for an unloaded word and test 加载更多. Check the absence of removal controls. Test playback with a local voice and close during playback.

Signed in, cancel removal and refresh. Then remove only the test word and check the guest view, API and D1 for orphaned contexts.

## Gotchas

The helper omits AI credentials. Word capture must still work. Record missing local voices separately. Use only disposable text for shared screenshots. Keep live articles, credentials and cookies out of shared evidence.
