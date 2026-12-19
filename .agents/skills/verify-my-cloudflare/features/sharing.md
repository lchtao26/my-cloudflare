# Sharing

Readers copy a public article link and recipients read it without private controls or saved progress.

## Sub-features

- `article-share` Open the share sheet and copy the public URL.
- `share-copy-failure` Fall back to selectable text when clipboard methods fail.
- `share-public` Read `/s/{code}` without private controls or progress writes.

## How to get to it (user POV)

Open a normal article and choose 分享 in 文章导航. A recipient opens the copied `/s/{code}` in a separate signed-out context.

## Driving it with Orca

- **Sheet and copy.** With doctor passing, tap 分享. On mobile require bottom-aligned 分享文章 with the full URL, 关闭 and 复制链接, without a visible heading, title or author. Check short landscape and 320px with a long host: path and code stay together without horizontal overflow. Only 复制链接 copies. Drag the grip down to dismiss, reopen, and close with 关闭 or Escape without copying.
- **Fallback.** Block Clipboard API alone and check legacy copy succeeds. If both methods fail, require the full URL selected and 请手动复制链接. Record the copy result without exposing unrelated clipboard contents.
- **Public read.** Open the copied link in a separate signed-out context. Require title and body, no dock or saved highlights, and a progress line that advances on scroll. Verify no progress requests and no new `eink-progress:` localStorage keys. Open an invalid shared code and check the missing state and return action. A malformed direct path can show 返回列表 rather than the reader control. If clipboard contents cannot be read, label independently constructed URL proof separately.

## Gotchas

A signed-out session must be checked in the recipient context; tabs can inherit sessions. Close the extra owned tab at cleanup. Public reading and a progress line do not prove local or remote progress storage.
