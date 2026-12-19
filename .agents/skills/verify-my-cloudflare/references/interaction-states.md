# Interaction states

For each applicable asynchronous action, capture the starting screen, the input that triggered it, each distinct visible waiting or partial state and the settled screen. Repeat the relevant branch for cancel, failure and retry. If the action finishes between frames, note the gap. A controlled pause may hold a real request, then forward it unchanged. Record the pause and verify delivery after release. Never use an invented loading screen.

| Operation                                        | What to check while pending                                                      | How to verify completion or recovery                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| First page, category, refresh, pagination        | Loading, offline or refresh cue. Preserve prior rows on append                   | Compare URL, item identities and visible offset. Retry only the failed page                           |
| Global or related search                         | Distinguish edited draft from last submitted query                               | Try hits, empty, offline, reconnect, retry and return. A late reply cannot replace newer results      |
| Article, image, link or copy                     | Check public share targets. Keep collection links out of evidence                | Read copied value independently or record fallback. Test invalid addresses separately                 |
| Session, login, logout, account                  | Show pending and offline states separately from a guest                          | Cancel and retry. Check session boolean and destination without recording credentials                 |
| Read-only collection links                       | Check issuance starts only on expansion after login                              | Compare keys in memory only. Verify scoped cookie-free reads and rejection of bare paths              |
| Favorite, later, highlight, relocation or delete | Count outgoing mutations. Check repeated taps and cancellation                   | Compare identities before, after and on fresh read. Retry once. Check unrelated state is unchanged    |
| Local and remote progress                        | Keep the text readable during sync and errors                                    | Check the stored position after reconnect and in another context. Backward reading cannot reduce it   |
| Wordbook save, search, more and removal          | Capture pending lookup, save and removal. Check the toolbar has no extra notice. | Compare signed-in results, authorized JSON and D1 after each change. Check cancellation keeps the row |
| Explanation and speech                           | Capture first partial response, later content, interruption and close            | Retry, compare the excerpt and saved marks, check playback stops                                      |

## Cross-feature checks

- On a normal article record favorite state before selection. Save, reopen and remove a local highlight. Require no favorite POST and no change to that state. Repeat the no-POST check for both HTML action addresses and for later reading. Count the intentional favorite request separately with a safe seed or a boundary test.
- Opening a confirmation, entering a PIN in a standalone favorite form, cancelling verification or abandoning login must not commit the pending change. The login keypad and dock prompt have different submit behavior.
- Record the original highlight IDs and ranges before an explanation. Explicit selections can save before streaming finishes. Retry must not duplicate a mark. Choosing **生词** alone must leave highlights unchanged.
- Compare the first visible paragraph when switching modes or toggling controls. In a fresh public share context, check for absence of progress requests, new local progress entries and private controls.
