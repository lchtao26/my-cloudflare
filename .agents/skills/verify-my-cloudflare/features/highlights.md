# Highlights

Readers can view saved highlights publicly and signed-in readers can save, remove and relocate them.

## Sub-features

- `highlight-save-delete` saves selected text, avoids duplicate records and removes only the confirmed highlight.
- `highlight-list` shows public and signed-in highlights in account settings, grouped by article and linked to their positions.
- `highlight-relocate` lists pending unmatched quotes and lets signed-in readers update their location or delete them.
- `highlight-actions` opens actions on a saved mark without shifting the article or toggling the dock.

## How to get to it (user POV)

Open `/settings?view=highlights` through 账户 → 划线, or open a normal `/r/{code}` article. Signed in, select text and choose 划线; tap a saved mark for 解释, 学习, 复制 and 取消划线. Expand 待定位 in the list to manage unmatched quotes.

## Driving it with Orca

Use local auth and the isolated migrated D1 for edits; viewing needs no login. Select text and choose 划线. Check the visible mark, reopen the article, find the quote in 划线, follow its `#hl-{id}` link and check the local D1 row with a read-only query. Repeat the identical save and require one record. Verify these actions do not change the article's favorite state.

Open the settings list both signed out and signed in. Check consecutive excerpts from one article share a heading. Follow a saved quote and check the underline near the screen center and margin dot; scroll and check the dot disappears while the underline remains. Open `/s/{code}` and check the mark is absent.

Save two separate highlights in one paragraph. With dock visible and hidden, tap each mark and check its toolbar appears without opening Zen, shifting text or toggling the dock. Tap again to dismiss and switch between marks. Tap between wrapped underlined lines, then the last line and 复制; check the full text and immediate dismissal. In the `/e-reader/` edition long-press a mark to enter Zen.

Choose 取消划线 and require 确认移除 with the mark intact. Cancel with Escape or outside the dialog, then repeat and confirm. A fresh article read and local D1 must show only the chosen row removed. In Zen select an exact saved match and check 取消划线 is offered.

For a failed save, keep the selection, restore connectivity and submit again. Check the pending state and confirm one saved range after reload. For a failed highlights list request, check the error, restore service and choose 重试. Verify the fetched rows and confirm no extra writes. Label injected responses as simulated.

For relocation a saved quote must no longer match a readable article. While signed in expand 待定位 and check 打开文章, 重新定位 and 删除; an unavailable article offers only 删除. Cancel its separate 确认删除 dialog. Choose 重新定位 on a readable article, select one continuous range with native selection or Zen and tap 更新划线. Reopen the list and verify the new quote and destination; repeat an identical update and check the original row remains unique. Record a missing seed if every quote resolves.

## Gotchas

Writes require local auth and are limited to 1500 non-whitespace UTF-16 units per selection and 200 highlights per article. Check field and exact bounds when removing overlaps. Local D1 disappears during cleanup. Do not mutate Notion favorites as part of this journey.
