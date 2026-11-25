# 单一 skill 包 · 文件为真源 · state 为缓存

Status: accepted(2026-11-24;部分被 ADR-0021 取代(2026-11-25 单栏编辑器与账本外置),其余决策有效)

## 背景

ADR 0018 把写作规则 md 定为真源、风格卡字段留 state， md 由字段渲染回写。第一性原理重审发现这只是把冗余搬家：同一份写作知识仍有三个表示——风格在 `state.styles[i]` 字段 / 每风格 md / 导出 SKILL.md 的 `## 风格`；规则在 `state.skills[]` / 全局规则 md / 导出 SKILL.md 的 `## 写作规则`。而且两个结构相同的东西用了相反的真源方向（全局 md 是文件真源、风格字段是 state 真源），Q14 的悖论是设计自己长出来的。

更根本的问题：用户要「直接改底层 skill 文件」，而那个文件 `<DSH_HOME>/skills/writing-desk-voice/SKILL.md`（`src/learn.js:21-40`）当前是 `exportSkill()` 的单向导出，改了会被下次导出覆盖。这是概念 bug。

三条第一性原理：(1) 一个事实只有一个权威表示，环境是事实源、文档是 cache；(2) 全局 vs 风格是 scope 差异，不是两种存储机制；(3) 能删的表示比能加的字段更有价值。参考 guizang-design：voice.md 是工具读写的真源，没有「导出」概念。

## 决策

| 事项 | 决策 |
| --- | --- |
| 目录结构 | 单一 skill 包 `<DSH_HOME>/skills/writing-desk-voice/`：`SKILL.md` 放全局写作规则，`styles/<id>.md` 每风格一份（frontmatter 放 name / icon / active）。不新建 `writing-desk/` 目录。 |
| 真源 | skill 包内文件是唯一真源；`state.styles` / `state.skills` 全部由文件解析而来，是内存缓存。所有写操作 write-through 回文件。删掉 `exportSkill()` 单向导出——文件本身就是 skill，没有「导出」。 |
| 全局 vs 风格 | 同一 skill 包内两个作用域：SKILL.md 装全局规则，`styles/*.md` 各装一个风格。不做「单文件 + active_style 分段」（那样多风格时文档很长、切换风格要重写同一文件）。 |
| proposed 不落盘 | 提炼规则的 proposed 阶段只在 state / UI，用户确认后才写入 md；文件里没有可见性元数据，status 过滤仍在 provider 侧。 |
| 手写 / 提炼分流 | 手写规则直接写文件、天然 `source:manual` 且 confirmed、免证据；提炼规则仍走 E2 三硬门槛（≥2 处原文出处且禁引图片行、标注样本篇数并隔离异质样本、显式声明事实底稿内容不得当风格证据；规则元数据已改按受众分文件，见 ADR-0021）。Q2 的区分不靠额外机制。 |
| 共享编辑器 | 一个编辑器组件三处复用（文章 / 全局规则 / 风格 md），实时渲染无切换；此处原定 split 分栏，已由 ADR-0021 的 CodeMirror 单栏取代；`renderMarkdown()` 补链接与围栏代码块（纯函数、不加依赖）。 |
| 图标 | 复用 `client/ui.jsx` 现有 SVG 注册表为精选子集；风格 md frontmatter 存图标名，emoji 兜底；不引 lucide 依赖。（改 lucide，见 ADR-0020） |
| 外部改动 | 文件是真源，UI 打开 / 聚焦时从文件重读刷新；仅当有未保存编辑才提示冲突，不做常驻 diff 机制。 |
| 工具契约 | `add_rule` / `add_style` / `update_style` 等专用工具契约不动；E2E 补「文件与 state 一致」断言。 |
| 留 / 回滚 | 按 darwin 规矩，留 / 回滚由 E2 盲评实跑决定（≥4 条、2 dev / 2 holdout、A / B 盲评、tally「严格更好或打平且更短→keep」、holdout 验收、记 results.tsv），不靠读文档打分。 |

## 不做

- 不保留 `exportSkill()` 单向导出，不设「导出 / 生成」按钮。
- 不搞「state 字段 + md 投影回写」的双真源模型。
- 不新建 `writing-desk/WRITING-RULES.md` 与 `writing-desk/styles/*.md`（0018 的路径作废）。
- 不把全局规则与风格合成单文件 + `active_style:` 分段。
- ~~不加外部依赖~~ → ADR-0020 授权 lucide、ADR-0021 授权 CodeMirror 3 包（markdown 语言包仍不加）。
- 不改专用工具契约。

## 后果

- 三类表示收敛成一类：skill 包内文件。state 是纯缓存，「哪份是真源」不再有歧义。
- 规则元数据（kind / confidence / evidence）不再随散文落盘：散文文件只放人读、模型读的规则句，程序字段进旁路账本 `rules.meta.json`（origin / observation / support / evidence），按 `ruleKey` 关联。行尾 `<!-- hard · 0.8 · 样本A L12 -->` 方案作废，账本外置见 ADR-0021。
- 「直接改底层 skill 文件」字面成立——前提是 DSH 加载器确实读取该路径，见「实施前验证」。即使不自动加载，链路也可经 preset-skill 的 provider 从 state（文件解析的缓存）读取，不依赖 DSH 扫描。
- `editStyle()`（`client/style.jsx:71-95`）从字段编辑改为 md 编辑，风格维度的解析与回写要稳。
- 手写规则绕过证据链、提炼规则仍受门槛——证据纪律只约束 AI 提取，不约束用户手写。

## 代码影响（预期，实现时核对）

- `src/learn.js`: 删 `exportSkill()`；新增文件→state 解析与 state write-through 回文件。
- `src/preset-skill.js` / `src/style-material.js` / `src/skill-rules.js`: provider 能读到文件真源；proposed 不落盘。
- `src/ops.js`: 文件读写 op 与 STYLE_FIELDS / SKILL_FIELDS 的 frontmatter 映射。
- `client/style.jsx`: hero 换黑底扫光；底部改全局规则编辑器；风格编辑改用共享编辑器；图标改 frontmatter + picker。
- `client/work-editor.jsx` / `client/util.js`: 抽通用编辑器、`renderMarkdown` 补链接与代码块。
- `client/ui.jsx`: 扩充 SVG 注册表。
- `test/e2e-creation.test.js` 等: 加「文件与 state 一致」断言。

## 实施前验证（已核实）

fact-skill-load 只读探查 DSH 源码（asar 内虚拟路径）结论：

- DSH **确实扫描** `<DSH_HOME>/skills/*/SKILL.md`：由 `@deepseek-ai/dsh-skill-filesystem` 实现，本 profile 全局挂载。规则为**非递归**、仅直接子目录、目录内文件名严格大写 `SKILL.md`；frontmatter 必须含字符串 `name` 与 `description`（`dsh-skill-filesystem/src/index.ts:263,737-765,824-832`）。
- 但扫描器**只把 name + description 注入每轮 `<available_skills>` 目录，正文不自动进上下文**（`dsh-tool-skill/src/index.ts:258-287,275`）。正文仅两条注入路径：模型显式调 `skill` 工具，或用户输入 `/<name>`（`:128,202`）。
- 当前 `writing-desk-rules` / `writing-desk-craft` 走的是 preset 内的 skill provider + `dsh-tool-skill` 的 list→get（`cordis.patch.yml:21-26`、`src/preset-skill.js:79-98`），**不是**目录扫描。
- `<DSH_HOME>/skills/writing-desk-voice/SKILL.md` **当前不存在**，除通用扫描器外无任何显式消费者；唯一写入者是 `src/learn.js:21-41` 的 `exportSkill()`，由 `skills/export` op 调用。

后果（影响实现，不改架构决策）：

- 「文件是真源」≠「模型自动看到正文」。创作模式里规则进模型仍靠 preset provider 的 list → get，因此 provider 的 `get()` 必须从 skill 包文件读正文（或在 state 由文件重建时同步），否则改了文件模型看不到——这正是「state 是文件解析的缓存」的实现要求。
- 文件 frontmatter 的 `name` 应与 preset provider 注册名一致（都用 `writing-desk-rules`）。按 `dsh-skill/src/index.ts:551-565` 的按名合并（同名以最近层覆盖），scope 层 provider 会覆盖全局扫描那条，目录里只出现一个 skill，避免「两个规则 skill」的困惑。旧导出名 `writing-desk-voice` 不再使用。
- 全局规则因此是「创作模式写作会话内生效」；要让它在普通对话可见，仍需模型显式加载。这符合用户「仅限写作规则、在创作台里直接改」的初衷。

## 回滚

git 历史回退；skill 包内文件是唯一真源，删除后回到旧单向导出形态；工具契约未动，E2E 断言随回退移除。
