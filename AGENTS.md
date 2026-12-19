不要使用 modern-web-guidance 的 CSS 和 JavaScript 语法。阅读器要在 Chrome 73 和 Silk 80 上运行。

| 阅读器规则                                                                                                        | 自动检查                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 点击或轻触后不残留焦点框。键盘返回导航控件时保留焦点，用短线指示当前位置。不要用 `blur()` 清除焦点。              | `test/reader-column.test.ts` 的键盘、鼠标与触屏用例，运行 `npm run build` 和 `npm run check:client`。                                                 |
| 版本只由路径决定。登录后 `/e-reader/` 下长按正文直接摘录，标准路径保留系统选字。登录和返回保持版本。              | `test/reader-column.test.ts` 和 `test/read-access.test.ts` 的跨版本导航、登录和划线用例，运行 `npm test`、`npm run build` 和 `npm run check:client`。 |
| 正文和摘录里的长按使用同一套手势处理。只收到触摸事件也能选字，短按或滑动不触发长按。                              | `test/reader-column.test.ts` 的 Kindle 纯触摸用例和 `test/press-hold.test.ts` 的移动、滚动与松手用例。                                                |
| 收藏、划线和生词本只允许登录用户在站内查看。外部 GET 链接按来源和集合鉴权，拒绝时不读数据、不重定向、不复用缓存。 | `test/open-api.test.ts`、`test/feed.test.ts` 和 `test/highlight.test.ts` 的访客、错用密钥、轮换、缓存及旧路径用例，运行 `npm test`。                  |
| 收藏和划线的等待提示跟随各自操作。确认页要说明目标和动作。                                                        | `test/favorite.test.ts` 的直达页用例和 `test/reader-column.test.ts` 的并发、登录与重定位用例。                                                        |
| 设置里只有展开后才获取链接。悬停和轻触不出现整行灰底，复制失败可手动复制。                                        | `test/reader-column.test.ts` 的设置、悬停、复制与登录过期用例，运行 `npm run build` 和 `npm run check:client`。                                       |
