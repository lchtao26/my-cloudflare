# Reader verification map

Start with [launch and doctor](../SKILL.md). The feature ID is the filename without `.md`. The IDs under **Sub-features** identify individual checks. Pick a row for a targeted check. For a full pass, exercise each row live and report each unproved branch. A passing entry point cannot stand in for the other entries.

| Journey                         | Where to start                                   | Decisive observation                                                               |
| ------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [首页与分类](home.md)           | `/reader`, direct tab or page, legacy URLs       | Correct category, items and return position after navigation                       |
| [全局搜索](search.md)           | 搜索文章 or /                                    | Submitted results, draft, scroll position and focus survive return                 |
| [文章阅读](reading.md)          | List item or `/r/{code}`                         | Body, images, mode switching and controls work on the chosen seed                  |
| [相关文章](related.md)          | 相关文章                                         | Current article stays excluded across queries                                      |
| [分享](sharing.md)              | 分享 or `/s/{code}`                              | Copied URL opens publicly with no private controls or progress writes              |
| [阅读进度](progress.md)         | Scroll a long article, reopen in another context | Local resume and explicit remote sync respect the furthest position                |
| [登录与退出](authentication.md) | 登录, `/auth`, 退出登录                          | Session and destination agree after login, cancellation and logout                 |
| [账户设置](account.md)          | 账户 or `/settings`                              | Visitor, signed-in and unavailable states differ. AI routing is automatic          |
| [收藏与待读](favorites.md)      | Dock and direct action URLs                      | Only an intended favorite operation may update Notion                              |
| [选字与摘录](selection.md)      | Native selection, Enter or long press            | Exact excerpt, order and scope survive changes to the selection                    |
| [划线](highlights.md)           | 选择文字, saved mark, 账户 → 划线                | Correct saved range, article anchor, relocation and deletion after reload          |
| [解释](explanation.md)          | 解释 from Zen or a saved mark                    | Stream matches the excerpt. Retry cannot duplicate a saved range                   |
| [学习](study.md)                | 学习                                             | Lesson, dictionary and speech track the same excerpt without adding a mark         |
| [单词本](wordbook.md)           | 账户 → 单词本 or 学习 → 单词本                   | Public search and source links work. Only signed-in users can save or remove words |
| [订阅与图片](feeds.md)          | Book, excerpt and later RSS links                | Parse items, open the linked article and decode proxied images                     |
| [公开接口](public-api.md)       | Favorites, highlights and wordbook endpoints     | Public fields, cursor order, cache policy and rejection paths                      |

## Run order

1. If testing missing configuration, start the default instance, exercise disabled login and all three public APIs, retain proof and clean up. Configuration is fixed at launch.
2. For full authenticated coverage launch once with temporary local auth. Stay signed out first. Cover home, search, reading, related, sharing, local progress, account and favorite cancellation. Check the action routes before entering credentials.
3. Sign in. Revisit account and guarded routes. Select text, try explanation and study, save a highlight, follow it from settings and read the public API while rows exist. Check progress in independent sessions. Check the public wordbook from a guest profile. Remove only test words and test marks, verify the fresh state and sign out. Exercise the feeds before teardown.
4. Apply the [interaction checks](../references/interaction-states.md) and [device matrix](../references/device-matrix.md) across these journeys. Record [results and evidence](../references/evidence.md). Keep production builds, isolated Workers and simulated responses distinguishable.
