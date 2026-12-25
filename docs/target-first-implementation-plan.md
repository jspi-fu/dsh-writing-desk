# 按目标成稿与多平台改写实施计划

基线：`f64db56`（工作区干净）。本轮只更新设计与 ADR，不改代码。无存量用户，不做迁移；本地数据按新结构直接读写。

## 后端批次

### B1 成稿与平台稿语义

- `src/ops.js`：`create_work_variant` 改为空稿 + `sourceDraftId/contentRev` 来源指针；`create_work` 不再消费排期；`record_work_dispatch` 成功时按排期目标消费；`writeCurrent` 写平台稿内容字段时记录 `variant.style`；`draftId` 白名单只接受当前平台目录可写目标。
- `src/work.js`：`tags` 默认空数组、`digest` 默认空串；补 `workLatestRev` 与逐目标“有改动·未重新发布”判定所需字段。
- `src/tools/write.js` / `src/tools/read.js`：`create=true` 保持原子建写；read 返回稿件既有 `style.voice`、真实来源与 `limits`，去重来源字段。
- `src/bridge.js`：投递快照继续带 `tags/digest`；平台稿发布成功后触发排期消费。
- 验收：空平台稿不复制正文；写回记录文风快照；排期在草稿/编辑/失败时不消费、目标发布成功才消费；未知 draftId 被拒绝。

### B2 平台目录、限制与登录态

- 新增 `src/platform-catalog.js`：统一条目 `{id,name,kind,icon,state,reason,styleId,styleName,canWrite,canPublish}`；只列当前已登录/已连接目标；写稿与发布可用性分离。
- `src/targets.js` / `src/targets-schema.js`：透传非 CMS 站点连接；清洗 `limits`；平台登出后保留已有平台稿，但目录不展示。
- `src/platforms.js` 与新 `client/publish-check.js`：共享 limits 常量与 `inspectDraftLimits`；覆盖标题、正文、话题、图片、封面比例；不静默截断。
- `extension` 侧：`targets.json` 的 limits 由适配器常量生成；`delivery` 透传 `tags/digest`；补跨包同源断言。
- 验收：未登录平台不出现在所有列表；已有平台稿在登出后仍可打开并标「未登录」；小红书/公众号限制用例全绿；扩展 targets 与工作台 fallback 一致。

### B3 文风文件真源

- `src/store.js`：`isUserStyle` 改为所有非示例文风；启动时按 `styles/<id>.md` 重建；state 只保留 `activeStyleId/siteIcons/styleProposals/knownSites` 等。
- `src/style-presets.js` / `src/seed.js`：初始六张文风按新包结构生成/恢复；不做历史迁移。
- `src/preset-skill.js`：provider 文案与技能内容去掉旧“未绑定平台使用默认文风”的冲突口径；文风按稿件作用域取。
- 验收：六张初始文风都有 `styles/<id>.md`；文件改动重启后生效；state 不再保存预设正文副本；默认文风只在 Hero 切换。

## 前端批次

### F1 编辑器顶栏与稿件下拉

- `client/work-editor.jsx`：保留现有顶栏动作和格式栏；删除第二行稿件条；把稿件切换做成顶栏下拉（类似模板下拉），列通用稿/平台稿、状态点、文风名；下拉底部放「+ 新建平台稿」与「多平台改写」。
- 稿件切换前保存，冲突留原稿；平台登出时已有平台稿显示「未登录」并禁用发布/多平台。
- 验收：顶栏只有一行动作；第二行不存在；切稿不丢投递与锁；窄屏 360–480px 无横向溢出。

### F2 多平台一键改写

- 新增 `client/produce.js`：统一 `startProduce`；目标选择使用 `platform-catalog`；默认上次目标集合，无记录时预选当前平台+已登录已绑定平台；为每个目标建空平台稿；来源会话优先当前稿已登记会话，可选新会话。
- `client/session-link.js`：生成一份带各目标 `draftId`、来源 `sourceDraftId + sourceRev` 与改写意图的多目标请求；只预填输入框草稿，不自动发送；引用签保留作品/稿件指针。
- `client/card.jsx`、`capsule.jsx`、`wall.jsx`、`content.jsx`、`reminder.jsx`：成稿入口统一走 `startProduce`。
- 验收：一次点击只预填一份请求；每个目标有独立空稿；来源会话正确或新建；用户发送前不产生模型回合。

### F3 风格页、作品页与发布呈现

- `client/style.jsx` / `style-editor.css`：默认文风只在 Hero 切换；卡面去「设为默认」；平台绑定管理只列已登录平台；文风编辑平台区只读+跳转。
- `client/content.jsx` / `index.jsx`：导航「内容」→「作品」；未发布行尾常显「归档」「删除」；新写回细环按全稿最新写回、逐目标改动。
- `client/work-editor.jsx`：仅公众号稿用公众号预览与模板；通用稿/其他平台用中性 Markdown；底栏按平台 limits 显示字数/标签/图片预算；`tags` 行与 `digest` 输入。
- `client/publish-check.js` / `publish-dialog`：按实际取稿分组；缺平台稿行内给「写平台稿」；发布前用 `inspectDraftLimits`，失败可重试。
- 验收：风格页只有 Hero 一个默认入口；作品页行尾按钮常显；公众号模板不污染通用稿；发布前体检按平台显示阻断/提示。

## 验证顺序

1. 后端单测：`pnpm --filter @jspi-fu/dsh-writing-desk exec node --test test/work-variants.test.js test/work-fields.test.js test/targets-limits.test.js test/read-limits.test.js test/preset.test.js`
2. 前端单测/浅渲染：`client-wiring`、`work-editor-components`、`produce`、`session-link`、`publish-check`。
3. 全量：`pnpm verify` 与 `pnpm --filter @jspi-fu/dsh-writing-desk test:gui`；GUI 覆盖 360/390/480/527/900/1280 六档宽度。