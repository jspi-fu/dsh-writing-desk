# 0059 平台硬限制随目标快照下发与稿件标签摘要

状态：已采纳，待实施（2026-12-24）。落地 [ADR 0054](0054-platform-bound-voices.md) 中「平台硬限制不进文风卡、由适配器提供」的约定，修订 [ADR 0055](0055-unified-voices-and-binding-manager.md) 中「连接删除后不展示」的条款，并与 [ADR 0057](0057-target-first-produce-and-first-content-schedule-consume.md)、[ADR 0058](0058-single-voice-md-truth-and-voice-scope.md) 配套。

## 背景

小红书适配器硬编码标题 20 字、正文 1000 字、最多 18 图、最多 10 标签且至少 1 图否则失败，超出部分在发布端静默截断；但模型侧没有任何渠道获得这些限制，编辑器也无提示。发布体检只硬编码公众号 64 / 30000 / 120，且对非公众号目标过滤掉标题字数、正文字数、缺封面与摘要提示。稿件模型没有 `tags` 字段，bridge 投递快照与扩展 delivery 也不透传标签，小红书适配器拿到的标签恒为空；`coverText` 被 Store 截为 40 字却拿去按 120 字检查公众号摘要，摘要与封面文案混成一个字段。

预览与模板不按平台显隐：非公众号稿与通用稿仍套公众号外壳或 `themeId` 模板样式，而实际投递发 Markdown，顶栏模板按钮对所有稿可见。平台列表散落在四处各自拼装：排期只存三个中文平台名，新建平台稿混入未连接站点，目标快照清洗只放行 WordPress、Typecho、MetaWeblog 三种协议且上限 50 站，`targets.json` 缺失时自建站整批消失；开放中的 #45 要求非 CMS 站点连接与故障目标保留可见，与 ADR 0055 的「连接删除后不展示」冲突。

## 决策

- **统一平台目标目录。** 新增共享纯模块 `platform-catalog.js`（放 `dsh-plugin/src/`），输入 `targets`、`styles`、`siteIcons` 与本地 `knownSites`（state 小字段记 `{ id, name, lastSeenAt }`，扩展未开时仍能显示已绑站点名），输出统一条目 `{ id, name, kind, icon, state, reason, styleId, styleName, canWrite, canPublish }`。内置 21 平台恒在；写稿可用性与发布可用性分开（未登录可写稿、不可发布并说明原因）。成稿目标条、编辑器按平台改写、排期目标、平台绑定管理与发布弹窗共用此目录，废弃各处私有拼装与排期三中文硬编码。
- **平台硬限制单一真源随目标快照下发。** 扩展生成 `targets.json` 时按适配器常量给每个平台与站点连接附 `limits`（`titleMax`、`bodyMax`、`tagsMax`、`imagesMin`、`imagesMax`、`coverRatios` 等）；目标快照清洗以数值白名单校验放行。`targets.json` 缺失时工作台用内置 fallback 常量（与适配器同源对齐并由测试断言一致）。`writing_desk_read` 按 `draftId` 返回 `limits`、`style.voice`、真实来源（含 `sourceDraftId`）与中文 `label`，即使目标 `exists=false` 也返回目标文风与限制。
- **共享发布体检。** 新增纯函数 `inspectDraftLimits(draft, limits)` 输出阻断项与提示项，替换按公众号提示键过滤的做法；公众号原有提示映射到新检查器并保留一级标题重复检查。发布前如实列出小红书标题 20、正文 1000、话题上限与至少 1 图等限制；投递不得以静默截断冒充正常发布，适配器若仍兜底截断须在体检或回执显式告知。
- **发布标签与摘要字段。** `CURRENT_FIELDS` 与 `CONTENT_FIELDS` 增加 `tags`（发布标签，`string[]`）与 `digest`（公众号摘要，不超过 120 字）；`coverText` 维持封面文案语义（不超过 40 字）。两者参与 `contentRev` 与改动比对；bridge 投递快照带 `tags` 与 `digest`，扩展 delivery 透传至适配器 Article，小红书界面称「话题」。编辑器按平台是否声明支持标签显示标签行与底栏预算；旧数据缺省空值不使 `contentRev` 暴涨。
- **预览与模板按平台显隐。** 仅 `weixin` 稿使用公众号阅读视图（可编辑 `accountName`、可换 `themeId` 模板、手机与桌面切换）；通用稿与非 `weixin` 平台稿用中性 Markdown 预览，不套模板样式与公众号署名；顶栏模板按钮只对公众号稿出现。通用稿若在发布时改投公众号，发布弹窗该行标注将按所选模板转公众号排版。
- **站点连接与 #45 边界。** 目标快照清洗放宽非 CMS 站点连接行透传（兼容 #45 的 connections 投影，本期不实现站点包导入、权限确认与脚本执行）；离线、故障或已删除连接在绑定管理与目标目录中保留可见、标注原因、允许解绑残留绑定，修订 ADR 0055「连接删除后不展示」条款。
- **导航与图标收尾。** 顶部导航「内容」改名「作品」（灵感 · 作品 · 排期 · 风格）；新增 Archive 图标用于归档，send 映射为 lucide Send；作品页未发布行尾常显「归档」「删除」短文字按钮，不折进更多菜单（符合 `ui-overflow` 规则）；新写回细环按全稿最新写回、有改动逐目标判定、手动归档草稿显示「草稿」。

## 代价与边界

- 适配器限制常量与工作台 fallback 双处存在，由测试锁一致；新增平台或平台改版需同步更新。
- `limits` 扩展了 `targets.json` 结构，旧版扩展未提供时使用 fallback；标签字段进入稿件模型会影响 `contentRev` 与既有测试夹具，迁移只补空值。
- 站点连接投影与 #45 解耦：本期只做透传与目录，不实现站点包导入、权限确认与脚本执行。

## 验证

- 单测：目标快照清洗放行合法 `limits` 与非 CMS 连接并拒绝非法值；fallback 与适配器常量一致；`inspectDraftLimits` 覆盖小红书与公众号用例；`tags` 与 `digest` 进入 `contentRev` 与投递快照；旧数据迁移不涨 `contentRev`；非 `weixin` 预览不渲染模板与署名。
- 扩展测试：小红书适配器收到非空 `tags` 并按上限校验。
- GUI：md-root 宽度 360 / 390 / 480 / 527 / 900 / 1280px 无横向溢出；发布体检列出真实限制；作品页文字按钮常显；导航显示「作品」。
