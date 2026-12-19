# 书籍推荐 RSS

Cloudflare Worker 从 Notion「书籍推荐」数据库读取最近编辑的前 30 条书目，在 `/book.xml` 输出 RSS。每条书目的标题是书名。正文按作者、简介、出版社、来源和封面的顺序展示，各项之间留一个空行。作者写成“作者：姓名 | 作者介绍”，介绍为空时只保留姓名。出版社、来源和封面有值时才显示，来源名称链接到有效的「推荐来源」。封面不指定尺寸，由 Worker 经 `/book/p/{pageId}` 转发，避免把 Notion 的临时链接写进订阅源。链接优先取自「详情链接」字段；该字段为空或不是 HTTP(S) 网址时，链接到对应的 Notion 页面。没有书名或可用链接的记录不会进入订阅源。

## 配置

1. 在 Notion 创建仅具有“读取内容”权限的集成，并在「书籍推荐」数据库的“连接”中添加该集成。
2. 将集成密钥保存为 Cloudflare Worker Secret `NOTION_TOKEN`。部署配置要求这个密钥，缺少时 Wrangler 会阻止部署。不要将密钥提交到 GitHub。
3. `NOTION_DATA_SOURCE_ID` 已在 `wrangler.jsonc` 中配置为该数据库当前的数据源 ID。

本地开发时，把 `.dev.vars.example` 复制为 `.dev.vars`，填入密钥，然后运行 `npm ci` 和 `npm run dev`。首次部署可在登录 Cloudflare 后运行 `npm run deploy -- --secrets-file .dev.vars`，使代码和密钥同时上线；后续部署使用 `npm run deploy`。`.dev.vars` 已加入 `.gitignore`。

## GitHub 自动部署

推送到 `main` 后，GitHub Actions 会运行 `npm test` 和 `npm run build`，再执行 `wrangler deploy`。部署任务使用 `production` 环境，因此 `CLOUDFLARE_API_TOKEN`（权限为 Edit Cloudflare Workers，且只限本账号）和 `CLOUDFLARE_ACCOUNT_ID` 要放在该环境的 Secrets 中。

本地可运行 `npm run hooks:install` 启用 Git `pre-push` hook；之后每次 push 都会运行 Oxlint、测试和 Knip，并对本次推送修改的 JS/TS/JSON 文件运行 Oxfmt 检查。任一检查失败都会阻止 push。

`NOTION_TOKEN` 和 Instapaper 凭据保存在 Cloudflare Worker Secret 中。Worker 上还没有所需密钥时，Actions 会拒绝部署；先在本地执行一次 `npm run deploy -- --secrets-file .dev.vars`。不要再把这个仓库接到 Cloudflare Worker 的 Builds，否则每次推送会部署两次。

部署成功后的订阅地址为 `https://my-cloudflare.lichcode.workers.dev/book.xml`。接口返回 RSS 2.0，按 Notion 的最后编辑时间排序，为每本书使用稳定的 Notion 页面 ID 作为 GUID，每次最多输出 30 条。

旧地址 `/book/rss` 已停用，订阅读者需要改用 `/book.xml`。

Notion 的书籍推荐和阅读节选 RSS 在 Cloudflare 边缘和浏览器中缓存 5 分钟。缓存过期后必须重新读取 Notion；刷新失败时明确返回错误，不再继续返回过期内容。RSS 阅读器自身的抓取间隔仍由阅读器决定。图片缓存为 5 分钟。

## Sentry 错误监控

按 [Sentry 的 TanStack Start + Cloudflare 官方指南](https://docs.sentry.io/platforms/javascript/guides/tanstackstart-react/cloudflare/)接入。Worker 入口和收藏限速 Durable Object 使用 `@sentry/cloudflare`，浏览器使用 `@sentry/tanstackstart-react`。服务端已捕获并返回错误响应的异常也会主动上报；正常的参数错误、未登录和 404 不作为异常上报。本地性能采样率为 100%，生产为 10%，不启用会话回放。自动采集关闭用户信息、Cookie、HTTP 头、请求与响应正文、查询参数值、AI 输入输出及数据库参数，避免收集 PIN、凭据和文章正文。

本地将 `.env.example` 复制为 `.env`，填写前端的公开 DSN `VITE_SENTRY_DSN`。前端使用 `my-cloudflare-frontend` 项目；Worker 使用 `wrangler.jsonc` 中的 `SENTRY_DSN`，对应 `my-cloudflare-server` 项目。未配置 DSN 时不发送事件。本地环境标记为 `development`，生产环境标记为 `production`，可用 `VITE_SENTRY_TRACES_SAMPLE_RATE`（浏览器）和 `SENTRY_TRACES_SAMPLE_RATE`（Worker）调整采样率。

浏览器通过官方 `tunnel: true` 和 Worker 的 `serveTunnelIntegration` 同源转发事件，避免直连 Sentry 被浏览器或网络拦截。转发仅接受前后端项目的 DSN；未知 DSN 返回 403。

源码映射通过官方 `sentryTanstackStart` Vite 插件上传。构建时在 `.env` 或 CI 配置 `SENTRY_ORG`、`SENTRY_PROJECT` 和 `SENTRY_AUTH_TOKEN`；自建 Sentry 还需设置 `SENTRY_URL`。认证 Token 仅用于构建，不可加 `VITE_` 前缀，不能提交到仓库。插件在完整配置后启用隐藏 source maps 并在上传后清理生成的映射文件；缺少上传配置时不生成客户端映射。

公开的生产配置保存在 `.env.production`，不包含认证 Token。源码映射会上传到 `SENTRY_PROJECT` 列出的前后端两个项目。GitHub 自动部署使用 `production` 环境：将 `SENTRY_AUTH_TOKEN` 设为该环境的 Secret。配置完成后重新构建并部署。Cloudflare 自身的 source map 上传也已开启，用于 Worker 日志中的源码定位。

验证时，在本地浏览器控制台运行 `throw new Error("Sentry browser setup test")`，然后检查 Sentry 的 development 环境；服务端可临时在本地 Worker 的 fetch 中抛出测试异常，确认收到事件后删除该行。不要把用于抛错的测试路由部署到生产。

## Instapaper 稍后读 RSS

`/read/later.xml` 输出 Instapaper 书签的 RSS，默认读取 25 条未读书签；可使用 `limit` 和 `folder_id` 查询参数调整，例如 `/read/later.xml?limit=50&folder_id=starred`。Worker 需要配置 `INSTAPAPER_CONSUMER_ID`、`INSTAPAPER_CONSUMER_SECRET`、`INSTAPAPER_OAUTH_TOKEN` 和 `INSTAPAPER_OAUTH_TOKEN_SECRET` 四个 Secret，本地开发可填写到 `.dev.vars`。订阅地址无需登录即可读取书签，请妥善保管；接口不缓存内容。

## 阅读节选 RSS

`/read.xml` 从 Notion「阅读节选」的 **RSS** 视图读取条目：Worker 会读取该视图保存的 filter、列头 quick filter 和 sort。quick filter 与 filter 按 AND 合并后再查询对应 data source，使订阅源与视图列表一致。支持书籍、杂志和网页文章。中文条目使用「标题」；其他语言优先使用「标题翻译」，为空时回退到「标题」。标题仍为空时显示“无标题”。

RSS 条目只输出标题、指向水墨屏详情页 `/r/{6 位短码}` 的链接，以及稳定的 Notion 页面 ID 作为 GUID，不再附带 `description` 正文。正文、出处、术语等内容只在详情页呈现。中文条目使用「标题」与「正文」；其他语言优先「标题翻译」与「正文翻译」，标题为空时回退到「标题」，仍为空时显示“无标题”。视图设置了 sort 时按该顺序输出；未设置时保持 Notion 表格本身的顺序，不再改成最后编辑时间倒序。条目的 pubDate 使用页面创建时间。每次只读取视图的前 30 条记录。不满足视图条件、对应正文为空、没有有效链接或缺少 `ID` 编号的记录不会输出。

正文字段中的 `notion-file-block` 图片引用会在详情页转换为图片，并由 Worker 通过 `/read/p/...` 转发，避免使用会过期的文件地址。支持单独的开始标签、自闭合标签与带说明文字的 `<image>...</image>` 写法；成对标签内的说明文字会被忽略，不写入 `alt`，也不显示在图片下方。440px 及以下的视口中，支持容器查询单位的浏览器会将正文图片按原比例铺满屏幕宽度；其他情况保持正文栏宽度。图片块需属于对应节选页面，且仍被该条目使用的正文字段引用。无法解析的其他图片引用会保留为文字。

`NOTION_EXCERPTS_DATA_SOURCE_ID` 与 `NOTION_EXCERPTS_VIEW_ID`（RSS 视图）已在 `wrangler.jsonc` 中配置。请在「阅读节选」数据库的“连接”中添加与书籍推荐相同的 Notion 集成，并确保其有读取权限。部署后订阅地址为 `https://my-cloudflare.lichcode.workers.dev/read.xml`。RSS 地址无需登录即可读取内容；打开 Notion 页面仍需相应的页面访问权限。

## 阅读节选水墨屏页面

`/r/{短码}` 由 Worker 使用 TanStack Start 服务端渲染，首次访问返回含标题和正文的 HTML，关闭 JavaScript 也能阅读。`/reader` 列表和 `/s/{短码}` 分享页在浏览器端加载。React Query 通过 Worker 的 JSON 接口管理页面切换和写入状态。RSS 订阅地址由 Worker 直接返回 XML。

`npm run dev` 默认监听 `127.0.0.1:8787`，入口为 `http://127.0.0.1:8787/reader`。要预览发布产物，运行 `npm run build` 和 `npm run preview`。构建在 `dist/client` 产出页面外壳及静态资源，Wrangler 读取 Vite 生成的部署配置。

`/reader` 与 `/r/{6 位短码}` 为水墨屏设备提供极简 HTML 阅读页。详情页呈现出处、作者、正文、元数据与术语。有有效「原文链接」时，点按「原文」一行的标题可打开原文。普通详情页的底栏提供返回、相关文章、阅读模式、收藏和分享。点未划线的正文、标题或留白可显示或隐藏底栏。滚动阅读时底栏自动收起。

标准版入口是 `/reader`。Kindle 版首页是 `/e-reader`。也可以在「账户设置」切换版本。版本只由网址决定，不检测设备。Kindle 版固定白底黑字，文章、账户和登录页保留 `/e-reader` 前缀。两个版本共用登录状态、划线和阅读进度。复制的分享链接始终使用通用的 `/s/{短码}`。

列表底部点分类切换内容，再点当前分类回到顶部。文章旁的已读百分比来自本机阅读进度。

点列表右下角的放大镜或按 `/` 进入全屏搜索。在底部输入关键词，按回车或点放大镜提交。点输入框内的叉号清空关键词，点「取消」退出。打开搜索结果后，点文章底栏的返回箭头或用浏览器后退，可以接着浏览原来的结果。关闭搜索框后，下次搜索从空白开始。

有译文和原文时，点文章底栏中间的语言图标可选择「译文」「原文」或「双语对照」。当前选项反白显示。浏览器按文章记住选择。双语对照按段落顺序交替显示原文和译文，译文左侧有细竖线。原文和译文的对应段落含有相同图片时，图片只显示一次，两边的图注都保留。两边段数不同时，末尾多出的段落仍会显示。切换模式不调用 AI。

「阅读模式」浮在底栏上方，点右上角的关闭按钮或浮窗外侧即可收起。「相关文章」和「分享」从屏幕底部展开。点底部「关闭」、向下拖动抓手或在内容置顶时下拉即可收起。在「相关文章」底部修改关键词，按回车或点放大镜搜索。点叉号清空关键词。相关文章始终排除当前文章。列表和搜索结果中，出处与作者相同时只显示一次。离线搜索会保留关键词，联网后自动重试。

点「分享」在底部预览文章标题、作者和完整链接。长链接会自动换行。点「复制链接」才会写入剪贴板。浏览器禁止复制时，阅读器会选中链接，方便手动复制。

登录后点已有划线，划线旁会显示「解释」「生词」「复制」「取消划线」。这些操作只针对点中的划线。点「取消划线」后，点「确认移除」才会删除。点浮窗外或按 Esc 可保留划线。访客使用浏览器原生选文和复制功能，阅读器不接管长按或显示划线工具。

在标准版中，长按正文后拖动系统选区手柄，或用鼠标拖选文字。登录后，选区附近会显示「解释」「生词」「划线」「复制」。可以跨段选取同一种语言的正文。双语对照时，请分别选取原文和译文。

在 Kindle 版中，登录后长按正文或已有划线进入全屏 Zen 模式。底部始终显示「解释」「生词」「划线」「复制」，右侧是独立的关闭按钮。刚进入时，这些操作都作用于整段。长按某一句进入选字模式后，默认只操作这一句。如果从单句行直接进入选字模式，默认操作这一行。点选行、句或字后，这些操作只作用于选中的文字。清空选区会恢复当前层级的默认范围。

复制多处选区时，阅读器按正文顺序排列，不相邻的片段用换行分隔。关闭 Zen 后回到原来的阅读位置，底栏保持进入时的显示状态。

阅读器按显式换行、Markdown 块和列表项分行。长按一行可选句，长按一句可选字。只有一行或一句时自动跳过该层级。点返回箭头回到上一级并保留选择。键盘用户可聚焦段落并按 Enter 进入 Zen，再用「按句选择」「按字选择」缩小范围。对照原文请用底栏的「双语对照」。

选字时，按住第一个字滑到最后一个字，沿途的文字会依次反黑。可以跨行滑选，选多了就往回滑。松手后可以继续滑选另一处，也可以轻点单个字来补选或取消。要上下滚动长文本，请从两侧留白处起滑。

日期仅在有值时显示。分享页隐藏这些操作和名词解释。分享链接为 `/s/{6 位短码}`，与详情页使用同一个短码。短码由「阅读节选」数据库中名为 `ID` 的 ID 属性（Notion 自增编号）经带密钥的 Feistel 置换和 base62 编码得到，相邻编号的短码互不相似；Worker 可直接解码，无需存储。编号须小于 2^20，没有编号的条目不出现在列表与 RSS 中。旧的 `/read/{短码}`、`/read/d/{短码}`、`/read/d/{pageId}` 与 `/read/s/{pageId}` 地址已停用。修改 `SHARE_CODE_KEYS` 或 `SHARE_CODE_ALPHABET` 会使已有的详情与分享链接全部失效；服务端阅读进度按文章编号保存。短码只解析自己数据源内的条目，不能跳转到外部网址；随机猜测的短码约 4096 个中才有 1 个能解码出编号，其余直接返回 404，不请求 Notion，查无条目的 404 也缓存 5 分钟。这只是混淆，不是加密：仓库公开时，看过代码的人可以算出编号。分享页打开后隐藏文章底部导航，不读取或保存阅读进度；其他详情页在底部显示导航。 这些入口适用于所有设备。列表页的标题、出处和作者，以及详情页全部可见文本都经 `pangu` 调整中英文与数字间距，不改动 HTML 标签与图片代理地址。页面跟随设备的浅色或深色设置自动切换；浅色模式为黑字白底，深色模式为浅色文字与深灰背景。不支持系统主题的设备沿用浅色模式。页面使用衬线大字号、固定行宽、实线分隔与大触控目标。图片继续复用 `/read/p/...` 代理，缓存 5 分钟。

分类栏显示「全部、阅读、收藏」。阅读在 RSS 视图内筛选，匹配文春电子版（原文链接或备注包含 `bunshun.jp/denshiban/articles/`）或「提取来源」为 epub 的电子书。「收藏」读取 `NOTION_EXCERPTS_FAVORITES_VIEW_ID` 配置的「已收藏」视图，沿用该视图的筛选，并按最后修改时间倒序排列。每个分类每次加载 10 条。

访客可浏览列表、正文、公开划线和生词本。分享页 `/s/{短码}` 只展示文章，不展示划线。登录后可同步进度、修改收藏和划线、使用解释和收录生词。点列表右上角的「登录」并输入六位密码。浏览器会记住登录状态 30 天。

点首页右上角的账户图标进入账户设置页 `/settings`。页面顶部显示登录状态，「划线」入口预览最近的摘录。点开可查看全部划线。点「退出登录」后需再次确认。从列表进入设置后，返回时会保留原来的分类和阅读位置。

详情页在文章开头隐藏进度。开始滚动后，顶部以一条细线显示当前阅读位置。其他设备领先至少 2 个百分点且相差至少 40 像素时，展开底栏可在进度线下方看到其他设备的进度。点「同步」跳到该位置，点「忽略」保留当前位置并关闭这次提示。收起底栏时，顶部仍显示阅读进度。读到相近位置后，提示自动消失。

每篇文章的阅读进度先写入本机，再次打开时立即恢复滚动位置。远端 D1 只保留所有授权设备里最远的阅读位置。本地进度超过已知远端进度时才静默上报，回翻不会让远端进度倒退。网络或数据库不可用时页面会提示进度暂未同步。分享页不读取或保存阅读进度。

待读接口沿用收藏的密码验证。普通详情页可以收藏或取消收藏文章，对应修改 Notion「已收藏」的勾选状态。授权会话有效时可直接操作；会话失效后需要重新授权。浏览器使用有效期 30 天的 Secure、HttpOnly、SameSite=Strict Cookie 记住验证，不保存密码；更改密码或签名密钥会使已有验证失效。文章底栏的验证弹窗会在输入六位数字后提交。单独打开收藏或取消收藏地址时，必须手动确认。直接在浏览器打开划线或待读地址会返回原文章。分享页没有收藏入口。

启用收藏前，在 Cloudflare Worker 的 **Settings → Variables and Secrets** 中新增两个 Secret：`FAVORITE_PIN` 填六位随机数字（保留前导零），`FAVORITE_SESSION_SECRET` 填至少 32 字符的独立随机密钥（可用 `openssl rand -hex 32` 生成）。不要把实际值写进代码或聊天；本地开发只写入被 Git 忽略的 `.dev.vars`。Notion 集成除读取权限外，还需要在 Notion 开发者门户启用 **Update content** 权限，并保持连接到「阅读节选」数据库。新配置需要部署后生效。

### 网页划线与本地 D1

登录后在 `/r/{短码}` 选中文字，点「划线」保存。在 Zen 中，可以直接保存整段，也可以先选取部分文字。相邻选区合并为一条划线，不连续的选区分别保存。支持原文与译文；每条最多 1500 个非空白 UTF-16 代码单元，每篇最多 200 条。首次写入使用收藏的 PIN、会话、CSRF 和限速；重复提交相同选区不会产生重复记录。`/settings?view=highlights` 按保存时间显示划线（旧链接 `/reader?tab=highlights` 会自动跳转），相邻的同篇摘录合并显示来源，可跳回对应正文。正文的非空白内容变化后无法可靠确认划线位置，列表会标注「待定位」。登录后点开该条可选择「打开文章」「重新定位」与确认后「删除」；文章不可用时也支持在列表页确认删除。点击「重新定位」会进入对应文章的重新定位模式，可重新选择单个连续选区原地更新该条划线（保留原记录 ID 与创建时间），或直接删除；如果正文恢复原状，划线也会恢复显示。仅空白变化不会导致未定位。分享页 `/s/` 不加载或显示划线。从划线列表跳到正文后，目标划线首行左侧显示一个圆点。主动滚动后圆点消失。点已有划线，再点「取消划线」并确认即可删除该条记录。在 Zen 中选区与已有划线完全匹配时，也可以取消该条划线。删除同样使用 PIN、会话、CSRF 和限速。

### 公开生词本

- 选中词语或短语、点已有划线，或在 Zen 内选字，再点「生词」。阅读器立即打开生词本，保存所选文字、上下文和出处。**这些内容会公开。** 操作不调用 AI，不新增划线。Zen 未缩小范围时会收录当前整句或整段。
- 每个连续选区独立收录，非连续选区一起提交。服务器重新读取正文验证位置，保留原文写法，按语言和选文去重，忽略大小写并合并连续空白。不同词形不会自动合并。日文假名和拉丁字母辅助识别语言，其余采用正文语言。
- 保存选区所在句，跨句则保留所跨的句子。超长句在选文前后各保留最多 240 个字符，截断处标省略号。自动附带同段紧邻的前后句各一句，跳过重复、只有标点、超过 200 个 UTF-16 代码单元的邻句，截断的一侧不再添加邻句。
- 同一词的新位置和新出处会追加语境。同篇、同字段、同位置、同原句重复提交不会新增记录。旧词条保留已有释义和译文，不回查文章来补充旧语境。
- 访客可从「账户设置」进入「生词本」，搜索选文、原句、相邻句和出处，也可搜索旧词的读音和释义。点「仅看生词」可收起原句。朗读只使用本机语音。登录后确认移除一个词会同时移除它的全部语境。

### 阅读器 AI

「解释」由 Worker 自动选择服务。旧版设备上的服务偏好不再生效。生成时，Worker 会将必要的选文和上下文发给 OpenAI 或 302.AI。自动切换可能把同一份内容发给两家服务，并产生额外费用。

登录后，用浏览器选中文字或进入 Zen，点「解释」可查看当前范围的解释。顶部用引号标出摘录，长摘录可以展开。解释随生成逐步显示，连接中断时保留已收到的文字，可手动重试。服务未配置时，可点「复制摘录」复制当前引文。关闭解释会中止当前请求。从 Zen 进入时会保留选区，从划线工具栏进入时会回到正文。分享页没有此操作。

- 「解释」使用 `gpt-6-luna`。选区最多 1500 个非空白 UTF-16 代码单元。主动选中文字再解释会先保存划线。没有选中文字时，解释整段或当前句都不会自动保存划线。从划线工具栏解释已有划线时不会重复保存。阅读器只渲染允许的 Markdown 元素。

#### 自动选择 AI 服务

- 在本地的 `.dev.vars` 或线上 Worker 的 Secret 中设置 `OPENAI_API_KEY` 和 `AI302_API_KEY`。只配置一把密钥时只用对应服务。两把都为空或去掉首尾空白后相同时，暂停 AI 请求。请勿将密钥写入前端环境变量或仓库。
- Worker 校验会话、请求来源、CSRF 令牌和文章选区。浏览器只访问本站。旧版页面请刷新。旧版曾向登录用户下发 OpenAI 密钥，升级后建议轮换这把密钥。
- 两家都可用时，香港接入节点（HKG）优先用 302.AI 国内节点，其他节点优先用 OpenAI。接入节点不一定对应上游看到的出口位置。
- 在首段文字返回前，若服务明确拒绝当前地区、限流、网络中断、暂时不可用或 15 秒内没有返回文字，Worker 最多尝试另一家一次。两次尝试共用 60 秒。只有一家时直接使用完整预算。
- 已收到文字、主动关闭、鉴权失败、额度不足、内容政策拒绝或返回格式异常时停止自动切换。中途断流可手动重试。自动切换不会重复保存划线。

#### 本地验证

`wrangler.jsonc` 已绑定远程 D1 数据库 `my-cloudflare-highlights`。本地开发默认使用独立的本地 D1，不会写入远程数据库。要在本地测试划线，先准备原有 `.dev.vars`（包括 Notion 只读凭据、`FAVORITE_PIN` 和 `FAVORITE_SESSION_SECRET`），然后执行：

```sh
npx wrangler d1 migrations apply HIGHLIGHTS_DB --local
npm run dev -- --host 0.0.0.0
```

本地数据保存在本机 `.wrangler/`；这两个命令都不创建远程资源。`wrangler.highlights.local.jsonc` 也可用于独立本地 D1 测试，其数据库 ID 是占位符。若 Notion 内容或本地数据库不通，现有文章仍可阅读，划线保存会失败。

远程数据库已创建并应用初始迁移。后续上线前，先检查并执行待应用的远程迁移（`npx wrangler d1 migrations apply HIGHLIGHTS_DB --remote`），再部署 Worker；现有自动部署不会自动执行迁移。部署凭据需具备相应 D1 权限。数据库内含阅读痕迹，请自行管理访问和备份。

六位密码只有 100 万种组合，因此使用 SQLite Durable Object 对所有来源合并限速：15 分钟最多 5 次有效格式的密码尝试，包括成功的尝试。这个限制可降低分布式猜测风险，但恶意访问者也可能耗尽额度，暂时阻止本人登录；已有有效会话不受登录限速影响。需要更强身份保护时，可考虑为阅读路径配置 Cloudflare Access；分享页和 RSS 如需保持公开，应排除在其保护范围之外。

正文使用 1.75 倍行高、左对齐与随字号缩放的段距；标题使用 1.35 倍行高，并在大屏上放大。按默认根字号 16px 换算，小于 440px 的视口正文与按钮为 17px，440px 至小于 720px 为 18px；小于 720px 的文章标题为 24px、列表元信息为 16px。720px 及以上正文与按钮、文章标题、列表元信息分别为 20px、26.4px、17px。实际字号均使用 rem 设置。小于 440px 的视口左右留白为 1.625rem，440px 及以上为 1.25rem。正文在所有设备上统一使用 400 字重，标题与按钮使用 700。中文和日文优先使用系统自带的宋体（Songti SC）／明朝体（Hiragino Mincho、Yu Mincho），再回退到 Android、Linux 自带的 Noto Serif CJK 和 Windows 字体；英文原文使用 Georgia 等衬线字体。字体栈只列系统自带字体：Safari 不向网页提供用户自装字体，而自装字体只装了部分字重时，Chrome 会用错误字重渲染正文。不下载网页字体，Kindle 等不认识这些字体名的设备回退到 `serif`。

页面与导航保持中文语言标记，正文、标题和文末原标题分别标记实际使用的语言；缺少标题翻译而显示原标题时，也使用原文语言的字体。列表元数据保持中文语言标记。中日文启用严格标点换行规则，超长网址允许折行；旧浏览器忽略不支持的样式后仍可阅读。中英文间距继续使用 pangu，不再叠加浏览器自动混排间距。

列表页和详情页在触屏设备上仅点击正文栏两侧的空白处才会翻页，左侧向上、右侧向下；点击正文、图片或链接不会触发翻页。以鼠标或触控板为主要输入方式的设备不启用点击翻页，仍可正常滚动阅读。

详情页底部的「返回」与浏览器或设备的返回操作一样，回到历史记录中的上一页。

## 开放 JSON API

提供三个无需密钥的只读开放 JSON 接口，支持游标分页、`GET` / `HEAD` / `OPTIONS` 与跨域访问（`Access-Control-Allow-Origin: *`、`Access-Control-Expose-Headers: ETag`、预检允许 `If-None-Match`）：

- `GET /api/public/favorites`：读取 Notion「已收藏」视图（`NOTION_EXCERPTS_FAVORITES_VIEW_ID`）并强制兜底 `已收藏 = true` 筛选，按最后编辑时间倒序返回收藏文章元信息（`code`、`title`、`titleLang`、`originalTitle`、`originalLang`、`source`、`author`、`publisher`、`chapter`、`publishedDate`、`originalUrl`、`shareUrl`、`updatedAt`）。
- `GET /api/public/highlights`：读取 D1 `highlights` 表，按保存时间与 ID 倒序（`(created_at DESC, id DESC)` keyset 分页）返回划线列表（`id`、`code`、`field`、`quote`、`createdAt`、`shareUrl`、`article`）。
- `GET /api/public/wordbook` 返回公开生词，按最后追加语境时间 `updatedAt` 和 `id` 倒序排列。账户设置中可复制接口地址。部署前在已有 `0005_wordbook.sql` 的数据库上应用 `0006_wordbook_contexts.sql`。
  - 词条保留 `id`、`lang`、`head`、`word`、`text`、`code`、`field`、`shareUrl` 和 `createdAt`。顶层原句及出处对应首次收录。新词不生成 `reading`、`headReading`、`pos`、`gloss` 和 `meaning`，这些兼容字段为空字符串。
  - 外部工具按词条 `id` 合并，逐条读取 `contexts[]` 并按语境 `id` 去重。语境按时间倒序，包含 `word`、`text`（所在句）、`before`、`after`、`title`、`author`、`source`、`chapter`、`code`、`field`、`shareUrl`、`createdAt`。无邻句或缺少元数据时返回空字符串。
  - `offset` 是 `word` 在 `text` 中从零开始的 UTF-16 偏移，保留空白。可用 `text.slice(offset, offset + word.length)` 定位。`position` 是对应文章字段移除空白后的 UTF-16 偏移。旧数据无法确定的位置为 `null`。时间使用 UTC ISO 8601。

查询参数仅允许 `limit`（可选，默认 `20`，范围 `1`–`50`）和 `cursor`（可选，由上一页响应的 `nextCursor` 提供），响应格式统一为 `{ items, hasMore, nextCursor }`。规范查询串顺序为 `cursor` 在前、非默认 `limit` 在后；显式传默认 `limit=20` 或参数顺序颠倒会在访问上游前返回 `308` 规范化重定向以合并边缘缓存键。

安全与缓存设计：

- **最小暴露与域名无关输出**：除主动保存的划线片段、生词及其语境外，只输出基于 `PUBLIC_ORIGIN` 构造的公开分享页 `/s/{code}` 链接和公开元信息（避免无域名隔离的 Workers Cache 跨主机投毒），不暴露 Notion 页面 ID、Notion 内部链接、私有阅读页 `/r/` 路径、文章正文、术语或 D1 锚点字段。
- **防伪造与防缓存穿透**：`cursor` 使用基于 `FAVORITE_SESSION_SECRET` 派生的确定性 HMAC-SHA256 + AES-CTR（SIV）封装并绑定接口作用域；严格校验原始查询串（拒绝空 `?` / 重复 `&` / 百分号编码变体 / 未知或重复参数 / 非法 `limit` / 篡改或伪造 `cursor`）并拒绝 `Authorization` 及 Cloudflare Workers Cache 默认分键的 10 个代理/覆写请求头，全部在访问 Notion/D1 前直接返回 `400`。
- **Cloudflare Workers Cache 协同**：响应区分浏览器 `Cache-Control: public, max-age=60` 与边缘 `Cloudflare-CDN-Cache-Control`（收藏 `public, max-age=300, stale-while-revalidate=3600, stale-if-error=86400`，划线和生词本 `max-age=600`，避免 `s-maxage` 禁用 stale 能力），配合 RFC 9110 弱 `ETag`（支持 `If-None-Match` 返回 `304 Not Modified`）与 `Cache-Tag`（`open-api:favorites` / `open-api:highlights` / `open-api:wordbook`）。通过阅读器执行收藏/取消收藏、新增/重新定位/删除划线或增删词条后，Worker 会在 D1/Notion 提交成功后立即通过 `ctx.cache.purge` 主动清理对应标签的边缘缓存。

## 阅读器代码导航

| 要改什么   | 从哪里开始                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 请求入口   | `src/worker.ts` 处理页面外壳和 Cloudflare 绑定。其余请求由 `src/server/routes.ts` 匹配路径，`src/index.ts` 分派到处理函数。                             |
| 登录和写入 | `src/server/access.ts` 校验会话、来源、CSRF 和密码。登录走 `auth.ts`，文章操作走 `article-request.ts`。进度读写在 `progress.ts` 内检查登录状态。        |
| 选中文字   | `src/reader/native-selection.ts` 从浏览器选区取得字段、偏移和原文。`text-popover.ts` 用同一个范围定位菜单。服务端的 `selection.ts` 用文章内容复核位置。 |
| 请求和缓存 | `src/reader/queries.ts` 读取数据，`submit-action.ts` 提交操作，`reader-cache.ts` 同步文章和列表。`excerpt-session.tsx` 管理解释的流式文本和取消信号。   |

浏览器入口不能通过普通导入、转导出或动态导入加载 `src/server/`。运行 `npm run build && REQUIRE_DIST_CLIENT=1 npm test` 可同时检查模块依赖、旧浏览器兼容性和构建后的交互。
