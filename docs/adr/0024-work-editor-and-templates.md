# 0024 作品编辑器：预览升为第一等，模板决定发出去的排版

日期：2026-11-26
状态：已定案并实现。修 ADR 0014 的编辑器骨架与 ADR 0016（后者从未落地）。

## 背景

三件事叠在一起：

1. **界面失焦**。顶栏一行挤了 8 项、底栏 6 项，把"每次都用"和"一年一次"混在一起；「发布」和「导出发布包」并排出现，用户得先理解 outbox 才知道点哪个；整屏视图切换（「版式」）藏在正文滚动区底部。
2. **预览是假的**。预览只在切换后可见，且不渲染图片——`client/util.js:199-246` 那 48 行手写渲染器没有图片语法。模板更是从来没有存在过：ADR 0016 声称内置的 `vendor/gzh-skill-kit` 在仓库里零提交，`参考项目/gzh-skill-kit` 也没有 `render.py`。
3. **投递只收到 Markdown**。`src/bridge.js:352` 的 outbox 载荷只有 `articleMd`，扩展在 `bridge/delivery.ts:146-160` 无条件 `markdownToHtml()` 成裸 HTML。也就是说今天任何模板都不会出现在公众号里。

而扩展的渲染管线本来就是支持 HTML 的（`background/sync-service.ts:152-160`：`content: article.content || article.html || fallbackHtml`，只有都没有才转 markdown），Wechatsync 上游的 CLI 也收 `.html`（`参考项目/Wechatsync/packages/cli/src/index.ts:289,305`）——只是 CLI 那层在 ADR 0012 换成 Native Messaging 时被删了。**缺口在我们这一侧，补三个口子即可。**

## 投递出去的那份 HTML 是什么

是**正文**，不是发布包里的 `article.md`。两者的差别是本 ADR 有意划开的：

- `article.md`（`src/publish.js` 用 `articleWithFigures` 拼的）是导出物，开头补 `# 标题`、末尾把封面与配图按 `images/…` 追加进去——那是给「拿走一个文件夹」用的。编辑器不再提供导出（ADR 0024 撤掉「保存文件夹 / 导出发布包」），这条路只剩投递时宿主内部还走一遍。
- 投递的 HTML 由预览那一份渲染出来：只有正文，没有重复的 H1，没有塞在末尾的封面图。公众号的标题是文章字段、封面是封面上传位，正文里再放一遍是重复。

因此扩展侧 `content` 用 HTML 时，`title` 与封面仍由平台适配器按字段处理（`sync-service.ts` 原本就是这么发的）。若哪天作品真有了正文配图（`current.images`，目前没有编辑入口），要么在正文里写 Markdown 图片引用，要么回到「拼 `article.md` 再渲染」——届时先改这条。

## 决策

### 骨架

| 事项 | 决策 |
| --- | --- |
| 布局 | 自适应双栏：窗口 ≥ 900px 时左写右预览；< 900px 退成单栏，预览与编辑互斥切换。窄屏不靠缩放硬塞（No-Scale Rule）。 |
| 编辑内核 | 保留 CodeMirror 6（`client/md-cm.jsx`）。双栏状态下左栏是**纯源码**（语法高亮，不做即写渲染——右边已经在渲染了）；单栏状态下是**即写即渲染**（ADR 0021 的形态）。同一个组件一个 `mode` 参数，两套装饰。 |
| 预览 | 是常驻可见的一等公民，不是"藏起来再打开"。预览栏头部一行：模板下拉、手机/电脑形态切换。形态只改预览容器宽度：手机 375（带手机框）、桌面 578（公众号正文宽，无框）。 |
| 顶栏 | 一行，全部在顶栏：`返回 · 标题 · 保存 · 模板▾ · 继续创作▾ · ⋯ · 发布`（宽屏，预览栏常驻所以没有「预览」开关）；窄屏收到 `返回 · 标题 · 保存 · ⋯`，底部动作条只剩 `[编辑\|预览] 段控 + 发布`。窄屏的模板与继续创作进 `⋯`。理由：预览在宽屏本来就一直看得见，给一个开关只会让人误以为关掉能换来更大的编辑区；窄屏把六个动作塞进一行必然挤成图标，反而更难认。 |
| 标题 | 只有顶栏一个受控输入。标题区那一行只放封面文案与封面缩略图——同一个字段不做两个输入框。 |
| 底栏（宽屏） | 只有一条统计行：字数、保存提示、来源。不设动作按钮。 |
| 标题区 | 标题下方常驻一行：封面文案（40 字）+ 封面缩略图（可点换图）。封面属于"标题区"而不是正文工具。 |
| `⋯` 菜单 | 学习写法、来源明细、删除作品。删除走宿主 Dialog，不用 `window.confirm`。 |
| 保存 | 自动保存保留（停笔 700ms）；「保存」是可见按钮，脏时点亮，并存 Ctrl/Cmd+S。保存态文字与按钮合一：`已保存` / `保存中…` / `未保存`（可点）/ `有冲突`。 |
| 关闭 | 「返回」+ 左箭头；有未保存内容时先 flush 再关，不弹确认框。Esc 关闭，输入框中按 Esc 也关闭（先 flush）。 |
| 冲突 | 横幅两条路各写清代价：「载入新版（丢掉我这边的改动）」/「保留我的（覆盖会话刚写的）」。都降为普通按钮，破坏性那条不做主按钮。 |
| 平台宽度 | 三档（小红书 375 / 公众号 578 / 知乎 700）退场，只剩预览的手机/桌面两形态。 |

### 模板

| 事项 | 决策 |
| --- | --- |
| 引擎 | 新增 `markdown-it` 与 `juice`（均 MIT），以 devDependency 引入、由 esbuild 打进 `dist/client.js`，运行时不装依赖（同 ADR 0021 对 CodeMirror 的处理）。**不**引用 `extension/` 的任何代码（GPL-3.0，会污染 MIT 发行物）。 |
| 模板是什么 | 一段 CSS 字符串，根选择器固定 `#wd`。模板 = 内容块样式（段落、标题层级、引用、列表、代码、表格、图片、分割线），不带布局。 |
| 内置套数 | 首版 6 套，中文命名按语气而非版式来源。默认套随第一次使用自动应用，用户不用做选择。 |
| 渲染在哪 | **浏览器侧**。预览把 CSS 注入成 `<style>`（不内联，输入即刷）；投递时用 `juice.inlineContent()` 内联成自包含 HTML，随 `work/dispatch` 一起 POST。一份实现、一份输出：预览看到的就是公众号收到的。 |
| 作用域 | 每篇一个 `current.themeId`；设置里有默认模板；没选就落默认。换模板是纯 UI 状态 + 一个字段，不重写正文。 |
| 图片 | `markdown-it` 渲染出 `<img src="images/…">`（发布包相对路径）。内联成 data URI 由扩展侧完成——`inlineImageRefs()` **不用改**：它是按 ref 做子串替换，`<img src="images/…">` 与 `![](images/…)` 都能命中（`extension/packages/extension/src/bridge/__tests__/nm-protocol.test.ts:39-44` 有断言）。 |
| 不做 | 不做设计器、不做 60 个变量的可视化微调、不做模板导入导出。首版只"选"。（模板写成带少量 CSS 变量的字符串，将来加旋钮是加参数，不是改架构。） |
| 小红书/知乎 | 不套模板。本模板系统服务于公众号排版；其它平台由平台适配器自己决定样式。 |

### 继续创作

| 事项 | 决策 |
| --- | --- |
| 入口 | 顶栏「继续创作 ▾」，两项：**回到上次对话** / **新建对话**。 |
| 回到上次对话 | `uiWorkspace.openSession(sessionId)`（`dsh-client-ui-workspace/src/client/navigation.ts:45` 声明、`:293-295` 实现），按 id 打开既有会话，不新建。取 `work.sessionIds` 最近一个；多会话时该项展成子列表，按时间倒序并标出版本次数。 |
| 新建对话 | 沿用 `openWritingSession()`（`client/session-link.js:284-316`），素材以引用签落进输入框，等用户补意图。 |
| 会话指针 | 打开既有会话不新增 `sessionIds`；新建才追加（`link_work_session`）。 |

## 不做

- 不保留复制正文、保存文件夹、导出发布包（用户明确不需要导出与复制）。
- 不保留「标记已发布」（ADR 0023 已定投递即发布）。
- 不保留三档平台宽度。
- 不在主仓库引用 `extension/` 的 GPL 代码，包括它的 `markdownToHtml`。

## 投递侧要补的三个口子（已落地）

1. ~~`src/bridge.js` 的 outbox 载荷加 `articleHtml`~~ → `writePublishTask` 已支持可选的 `articleHtml`（`text(…, 1000000)`，空则整个字段不写），`src/host.js` 的 `work/dispatch` 从请求体读 `body.html` 透传。
2. ~~`native/helper.mjs` 的 `content` 放行新内容名~~ → 已放行 `'article-html'`，`taskMeta` 在有它时输出 `articleHtml: { shards }`。
3. ~~`delivery.ts` 有 `articleHtml` 就用它~~ → 已实现：拉 HTML 分片、跑 `inlineImageRefs`，作 `content`/`html`；`markdown` 保留原文，无 HTML 才回退 `markdownToHtml`。`inlineImageRefs()` **不用改**，它是按 ref 子串替换，`<img src="images/…">` 同样命中（有断言）。

`extension/` 是 GPL-3.0 的 vendored fork（`extension/UPSTREAM.md` 记了基线 commit），改它属于既有安排（ADR 0017 允许），但这是一次对上游代码的实质修改，合并上游时需要留意。
