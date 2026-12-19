不要使用 modern-web-guidance 的 CSS 和 JavaScript 语法。阅读器要在 Chrome 73 和 Silk 80 上运行。

| 阅读器规则                                                                                                | 自动检查                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 点击或轻触后不残留焦点框。键盘返回导航控件时保留焦点，用短线指示当前位置。不要用 `blur()` 清除焦点。      | `test/reader-column.test.ts` 的键盘、鼠标与触屏用例，运行 `npm run build` 和 `npm run check:client`。     |
| 登录后 Kindle 长按正文直接打开「专注摘录」，系统选区为空时也能划线。普通 Android 和 iPhone 保留原生选字。 | `test/reader-column.test.ts` 的长按、选文和划线提交用例，运行 `npm run build` 和 `npm run check:client`。 |
| 正文和摘录里的长按使用同一套手势处理。只收到触摸事件也能选字，短按或滑动不触发长按。                      | `test/reader-column.test.ts` 的 Kindle 纯触摸用例和 `test/press-hold.test.ts` 的移动、滚动与松手用例。    |
