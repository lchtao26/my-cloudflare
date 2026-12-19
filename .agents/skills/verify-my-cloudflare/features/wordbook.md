# Public wordbook

Anyone can browse saved words. Publishing a word requires a signed-in reader and an explicit action.

## Sub-features

- `wordbook-save` publishes a word with its original sentence and translation once per language and headword.
- `wordbook-browse` lets a guest search by headword, reading, gloss or sentence and open a public source.
- `wordbook-remove` requires a signed-in user and confirmation. Cancelling preserves the word.

## How to get to it (user POV)

Open 账户 → 单词本. To add a word, sign in and choose 学习 on a selection or a saved mark. Open the entry and choose 加入单词本. The lesson also links to 单词本.

## Driving it with Orca

Use an isolated local D1. Record the initial list, highlights and favorite state. Use an authorized short lesson or label the model response as simulated. Check the public disclosure beside the save action. Capture saving, completion and a fresh read. Repeat with the same headword in a different sentence. Check D1 and the [public API](public-api.md) retain one row and its first sentence.

In a separate anonymous profile, open 单词本. Try a matching reading, a translation and an absent word. Clear the search. With more than 20 entries choose 加载更多 and check earlier entries remain. Verify 查看出处 points to the public article and no removal control appears.

Signed in, cancel removal and refresh. Then remove only the test word and check the refreshed guest view, API and local D1. Confirm that neither highlights nor favorites changed.

## Gotchas

The helper omits AI credentials. A successful list read alone cannot prove saving works. Check session state in each profile. Keep private excerpts and credentials out of shared evidence.
