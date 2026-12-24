# 0037 网页收录的正文保真与收录页复制、下载

状态：已采纳（2026-12-05）

## 决定

- **Defuddle 从 0.14.0 升到 0.19.13，并开启 `standardize: true`。** 0.14 在关闭标准化时会把标题内的锚点当作正文链接输出，`mark`、`del`、`sup`、`sub` 等语义标签也会在提取阶段被压成纯文本。0.19.13 的 `standardizeHeadings` 重建标题、去掉 permalink/anchor，`standardizeContent` 保留脚注、callout 等结构，正好覆盖收录缺口。样本页验证：10 个 h2 全部输出为干净的 `## 标题`，不再带 `](https://…/#…)`。
- **Markdown 转换补齐 Obsidian 风格语法。** 在 [turndown.ts](../../browser-extension/packages/core/src/lib/turndown.ts) 增加标题锚点清洗、`==高亮==`、`~~删除线~~`、`<sup>/<sub>`、任务列表、脚注、callout、`<details>`、MathML 公式，以及 `colspan`/`rowspan` 表格回退为 HTML 的规则。标题规则同时服务标准 Reader 和没有标准化的微信/选区路径，避免只修一条链路。
- **收录页复制带 YAML frontmatter。** [buildClipboardMarkdown](../../browser-extension/packages/extension/src/popup/stores/stash.ts) 输出 `title`、`source`、`tags` 三个字段和正文；字符串按 YAML 双引号规则转义，标签输出为块状数组。复制的是当前编辑后的标题、正文和标签，不是重新提取的原页内容。
- **下载成为收录页的独立动作。** 「收录至工作台」右侧增加复制、下载两个图标按钮，悬浮显示文字提示。下载复用 [ZipDownloadAdapter](../../browser-extension/packages/core/src/adapters/platforms/zip-download.ts)，把当前标题和正文打成 `article.md` 加 `images/` 的压缩包；`STASH_DOWNLOAD` 消息只负责这次本地导出，不再经过投递目标或账号登录检查。
- **Markdown 压缩包不再是账号。** [adapters/index.ts](../../browser-extension/packages/extension/src/adapters/index.ts) 的 `LOCAL_ONLY_PLATFORM_IDS` 在平台元数据和登录态检查中排除 `zip-download`，但保留适配器注册，供下载按钮按 id 取用。账号页、投递页和平台目标不再显示「Markdown 压缩包」。

## 取舍

- **升级并开启标准化会改变所有通用网页的正文 HTML。** 这是有意的行为变化，不是只为修一个标题样本；代价是 Defuddle 会重排部分结构和类名，收益是标题、脚注、callout 等语义在进入 Markdown 前已经归整。阅读器候选仍按 [0036](0036-reader-decisions.md) 的文本长度、密度、结构和元数据评分比较，Defuddle 不因升级而享有优先权。
- **复制采用 frontmatter，而不是复刻 clipper 的完整默认字段。** 当前收录页只有标题、链接、正文和标签可编辑，写入作者、发布时间会制造假数据；frontmatter 只放真实存在的四个概念。
- **下载和复制共用当前编辑状态。** 用户改过的标题、正文和标签就是导出结果，下载不重新抓页面，避免第二次提取把用户的编辑覆盖掉。
- **下载失败不阻断收录。** 压缩包是本地便利功能；图片下载失败时保留原外链，正文仍写入 `article.md`，与既有 ZipDownloadAdapter 的行为一致。

## 后果

- 旧 ADR 0034「Defuddle 不再执行一轮重复标准化」的前提被本决定改写：现在由升级后的 Defuddle 执行一次标准化，调用方不再叠加第二套标题修复。
- 单元测试覆盖标题锚点、特殊语法、表格回退、frontmatter 转义；样本页的 10 个 h2 作为回归输入。
- 平台清单测试和 `CHECK_ALL_AUTH` 不再期待 `zip-download`；`getAdapter('zip-download')` 仍是下载入口。
