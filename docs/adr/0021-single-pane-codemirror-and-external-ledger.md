# 单栏即写即渲染 · 规则账本外置

Status: accepted(2026-11-25,取代 ADR-0019 的「默认 split」与「行尾元数据标记」两条,其余决策继续有效)

## 背景

风格页改版评审中，用户明确要求「Obsidian 那种同一个编辑区即写即渲染，而不是左原文右渲染」。ADR-0019 的编辑器默认 split、原文与预览两栏并列，这条诉求等于换实现。

按要求评估了五条路：CodeMirror 6 / ProseMirror-TipTap / contenteditable 手写 / textarea 叠加层 / Milkdown-Lexical。选定 CodeMirror 6（`@codemirror/state` + `@codemirror/view` + `@codemirror/commands`），理由：

- 能精确控制「光标行显源码、其余行渲染」，光标离开即复原，不需要在原文 / 预览两种模式间切换。
- 装饰器 API 只做渲染、不重建文档，可信源始终是 markdown 文本。
- 中文 IME 组合期可跳过重排，组合结束后补一次重算，不打断输入法。
- 无 markdown 语言包依赖，语法标记由装饰器解析。

其余四条的共同问题是多一层：Milkdown / Lexical 要引 markdown 语言包与整套框架，ProseMirror / TipTap 要自己写回 markdown 的序列化，contenteditable 手写与 textarea 叠加层要自己重做光标与 IME。

代价是新增 3 个运行时依赖，与 ADR-0019「不加外部依赖」相悖，故由本 ADR 显式授权并记录理由。三个包走 devDependency，构建时打进 `dist/client.js`，运行时不装依赖。

规则元数据也要换容器。ADR-0019 打算用行尾 `<!-- hard · 0.8 · 样本A L12 -->` 注释把 kind / confidence / evidence 随散文落盘；实践发现这会把程序字段暴露给人，用户明确反馈「不想看一堆置信度还有看不懂的符号」。改为按受众分文件：

- `SKILL.md` / `styles/<id>.md` 只放给人读、给模型读的散文，不加任何机器标记。
- `rules.meta.json` 是程序账本（origin / observation / support / evidence 等），用户永不打开。
- 两者按规则句子内容 join（`ruleKey`）；用户改写措辞即对不上账本，那条规则退化为纯手写规则，不报错也不清空。

## 决策

| 事项 | 决策 |
| --- | --- |
| 编辑器 | 单栏即写即渲染，`client/md-cm.jsx` 的 `MarkdownEditorPane` 一个实现复用三处（文章 / 全局规则 / 风格源文件）；「版式」预览是独立只读态，不再有原文 / 预览切换。 |
| 依赖 | 允许 `@codemirror/{state,view,commands}` 三个运行时依赖；不允许 markdown 语言包与其它编辑器框架。lucide 图标授权见 ADR-0020。 |
| IME | 组合期（`compositionstart` 到 `compositionend`）不派发渲染事务、不下发 onChange；组合结束后补一次重算与补报。 |
| 规则账本 | `rules.meta.json` 归程序，散文文件不加任何机器标记；账本坏了先留 `.bak` 再重写，不静默清空。 |
| 工具字段 | `writing_desk_add_rule` 等工具从 `kind` / `confidence` 改为 `origin`（manual / distilled）/ `observation` / `support`（样本篇数），证据走 `evidence`；此变更经用户确认（`src/preset-tool.js`、`src/skill-package.js`、`src/style-material.js` 一致）。 |
| 冷读 | `SKILL.md` / 风格文件里用户手写的散文必须原样保留（写回时不得丢行），并且对模型可见。 |

## 不做

- 不加 markdown 语言包。
- 不做 WYSIWYG 富文本模型（可信源仍是 markdown 文本）。
- 不把账本字段写进散文文件。
- 不做「原文 / 预览」切换按钮。

## 后果

- `client/md-editor.jsx` 只剩 `MarkdownPreview`；`client/md-cm.css` 随组件注入。
- `package.json` devDeps 新增三个 CodeMirror 包；`dist/client.js` 体积从约 345 KB 增至约 680 KB。
- ADR-0019 的编辑器与元数据两条改由本文档接管，其余决策（单一 skill 包、文件为真源、proposed 不落盘等）继续有效。
