# 风格页双层源文件：全局规则 md 为真源、风格卡字段留 state

Status: superseded by ADR-0019(2026-11-24 第一性原理重审推翻双真源模型;实现待落地)

## 背景

风格页当前把写作规则平铺在 `state.skills`（全局、proposed/active），风格卡在 `state.styles`（结构化字段），另有一个单向的「导出为 Skill」把两者拼成 `<DSH_HOME>/skills/writing-desk-voice/SKILL.md`，不能反向编辑。用户的核心目的是把写作自由度交还用户：直接改底层 skill 文件（仅限写作规则）、直接编辑风格源文件、删掉导出按钮改成全局规则编辑器。

术语先拆开：用户口中的「底层 skill 文件」「风格源文件」「全局写作规则」在旧代码里其实是同一份 SKILL.md 的两段。Q1 定了两层结构，Q7/Q8 定了两层的权威关系，Q2 定了证据门槛的适用范围。参考项目 guizang-design 的 `voice.md` 是工具读写 + UI 只读、全局 `humanizer-zh` 规则不可编辑——我们有意在可编辑性上分叉，只借它的证据纪律。

## 决策

| 事项 | 决策 |
| --- | --- |
| 两层结构 | 全局写作规则 md + 每风格风格卡 md；全局 md 只放所有风格共用的规则，以 leading word 指针下沉；风格 md 只放该风格专属的维度与依据，内容不重叠、都可编辑。名字与图标是独立字段、不进 md。 |
| 真源 | 全局规则 md 是真源，改文件即改规则。风格卡字段（名字/图标/维度）仍存 state，风格 md 由这些字段渲染、编辑后回写 state。理由：自由度诉求只针对写作规则；风格维度牵涉 add_style/provider/E2E，全量迁 md 解析风险大。 |
| 证据门槛适用范围 | 手写规则 `source:manual`、免证据、写进全局文件即生效；从样本提炼的规则仍走 E2 三硬门槛（≥2 处原文出处且禁引图片行、标注置信度并隔离异质样本、显式声明事实底稿内容不得当风格证据）。 |
| 顶部学习卡片 | 就是风格页 hero。借排期焦点的黑底令牌与视口门控，动画换成斜向柔光缓慢扫过（纯 CSS），不抄 conic 环形流光。 |
| 贴内容/链接选名字 | 选现有名字 = 追加素材到该风格并重算其规则、过用户确认闸门；不选 = 新建。 |
| 共享编辑器 | 抽通用 Markdown 编辑器组件给文章/全局规则/风格 md 三处复用；`renderMarkdown` 补链接与围栏代码块（纯函数，不加依赖）；默认 split 同屏。 |
| 图标 | 不引 lucide 依赖，扩充 `client/ui.jsx` 现有 SVG 注册表为精选子集，`style.icon` 改存图标名、emoji 兜底。 |
| 旧数据与 E2E | 首次加载从 state 一次性生成两份 md，之后增量同步；add_rule/add_style 等工具契约不动；E2E 补「md 与 state 同步」断言。 |

## 不做

- 不把风格维度全量迁成 md 解析（牵涉 add_style/provider/E2E，风险大）。
- 不抄 guizang-design 的只读 UI 与全局规则固定：这里两层都可编辑、全局规则可改。
- 不加新外部依赖（lucide、markdown 库都不加）。
- 不改专用工具契约。

## 后果

- 写作规则有文件级自由度、风格维度仍是结构化字段——两类数据两种权威，实现时要清楚标注哪份是真源，避免双写漂移。
- 「导出为 Skill」按钮删除，底部改成全局写作规则编辑器；旧的单向导出逻辑（exportSkill）保留为一次性生成的种子，不再是日常路径。
- 手写规则绕过证据链，提炼规则仍受门槛——证据纪律只约束 AI 提取，不约束用户手写。
- 这类结构改动按 darwin 规矩，留/回滚必须由 E2 盲评实跑决定（≥4 条、2 dev/2 holdout、A/B 盲评），不能靠读文档打分。

## 代码影响（预期，实现时核对）

- `src/learn.js`: exportSkill 改为一次性生成全局规则 md 与每风格 md 的迁移入口。
- `src/style-material.js` / `src/skill-rules.js`: 手写规则 `source:manual` 与提炼规则门槛分流。
- `src/ops.js`: STYLE_FIELDS 加 source 字段；SKILL_FIELDS 加 source。
- `client/style.jsx`: hero 换黑底扫光；底部改全局规则编辑器；风格编辑改用共享编辑器；图标改 picker。
- `client/work-editor.jsx` / `client/util.js`: 抽通用编辑器、`renderMarkdown` 补链接与代码块。
- `client/ui.jsx`: 扩充 SVG 注册表。
- `client/style-evidence.css` 或新 CSS: 动画样式。
- `test/e2e-creation.test.js` 等: 加 md 同步断言。

## 回滚

git 历史回退；md 由 state 生成，删掉生成文件即回到旧单向导出形态；工具契约未动，E2E 断言随回退移除。
