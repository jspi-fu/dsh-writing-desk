# Agent-facing 文本审计报告

审计对象：本仓的 agent 指令与规格文本（AGENTS.md、仓库技能、docs/agents、GLOSSARY/DESIGN/PRODUCT、docs/adr）。目标：把能机械执行的规则变成代码，删掉不再承担信息的散文，并用盲评消融实验检验剩下的文本是否值得占用上下文。

## 1. 结论

- **常驻上下文（每轮都注入）从 1293 B / 315 tok 降到 122 B / 31 tok**，降幅 90.6%（字节）/ 90.2%（token）。现在只剩 `AGENTS.md` 一行领域文档指针；仓库技能正文与 `docs/agents/` 约定文件已删除。
- **12 类规则转成可执行检查**（`scripts/agent-text-lint.mjs` + 12 个 check + 21 条自测），接入 `pnpm test && .githooks/pre-commit`；注释禁令改由 `pnpm test` 直接跑 `comment-lint` 强制，不再依赖散文提醒。
- **盘点发现 47 条 claim 级问题（error 级 28 条）→ 修复后 19 条，全部是 ADR 的历史引用 note，error 级 0**。修掉：13 处断链、8 处幽灵命令/上游模板引用、2 处 ADR 重号、1 张三列全同的自映射表、1 处过时标识符。
- **消融实验（2 任务 × 3 条件 × 3 复现，盲评 + 自动探针）**：T1 三条件均 100.0 分（天花板）；T2 A=99.0、B=99.5、C=99.0。聚合后 **A−B = −0.25、B−C = +0.25**，均低于预注册阈值 +2.0 → 两组文本集合都未通过，技能与 `docs/agents` 已删除。
- **从未被打开的文本**：`PRODUCT.md` 0/18 次；`docs/agents/issue-tracker.md` 3/18（只在 T2 的 A 组被读）；仓库技能 2/18（同样只在 T2 A 组）；`GLOSSARY.md` 4/18、`DESIGN.md` 2/18。
- 剩余 122 B 的领域文档指针是**唯一保留但未通过阈值的文本**：它在实验分辨率（31 token、饱和任务）以下，且“哪些文件是规范文档”无法由检查代理，属于检查抓不到的最小信息。此为对预注册规则的**明示偏差**，记录在 §8。

## 2. 盘点与处置

盘点工具：`node scripts/agent-text-inventory.mjs`（输出 `audit/inventory.json`、`audit/inventory.md`、`audit/manifest.json`；剪枝前快照在 `audit/baseline-pre-prune/`）。

| 文件 | 剪枝前 | 剪枝后 | 分类 | 处置与依据 |
| --- | ---: | ---: | --- | --- |
| `AGENTS.md` | 1044 B | 122 B | 常驻指令 | 4 段里 3 段是指向；UI 溢出菜单规则转成 `ui-overflow` 检查；删“注释清理”“议题”两段（前者由检查强制，后者实测无增益） |
| `.agents/skills/delete-comment/SKILL.md` | 2616 B | 0 | 常驻技能 frontmatter + 按需正文 | 删除：A−B 无增益（2/18 次打开），流程规则已由 `comment-lint` + `pnpm test` 承担 |
| `docs/agents/issue-tracker.md` | 5132 B | 0 | 按需指令 | 删除：内容是 `gh --help` 与上游技能模板的复述；A−B 无增益 |
| `docs/agents/triage-labels.md` | 1072 B | 0 | 按需指令 | 删除：三列表格左右两列逐行相同（自映射），零信息；标签用 `gh label list` 查 |
| `docs/agents/domain.md` | 2093 B | 0 | 按需指令 | 删除：引用不存在的 `GLOSSARY-MAP.md`、`/domain-modeling`、`/wayfinder` 等命令，且多上下文布局与本仓单上下文矛盾 |
| `DESIGN.md` | 40557 B | 37762 B | 参考文档 | 删 YAML 前缀 token 块（`colors`/`typography`/`rounded`/`spacing`/`components`，2776 B）：与 `styles.css` 重复且已漂移；正文保留并加 `design-frontmatter` / `design-token-refs` 检查 |
| `GLOSSARY.md` | 36771 B | 36771 B | 参考文档 | 保留（术语边界是判断，不是代码可导出的）；字段名与数值 claim 已由盘点核对 |
| `PRODUCT.md` | 5569 B | 5569 B | 参考文档 | 保留（产品判断），其中硬约束“不做模型调用 / 宿主版本 / 图标只用 lucide”转成 `product-boundaries`、`icons` 检查 |
| `docs/adr/*.md`（42 篇） | 约 285 KB | 约 285 KB | 决策记录（历史） | 保留（决策记录是本仓约定的判断落点）；只做机械修复：26 处 `extension/`→`browser-extension/` 断链、`0031` 重号改 `0042`、2 篇补状态行、3 篇补小节 |

盘点范围另含 README ×3、`UPSTREAM.md`、`LOGO.md` 等 human-doc（不改），以及 `参考项目/`（gitignore 的上游素材，非本仓指令）。

## 3. claim 分类口径与统计

- **复述代码或类型（删）**：自映射标签表、DESIGN 前缀 token、旧路径链接、`npm run` vs pnpm 命令、已被 ADR 覆盖的“导出不算发布”注释。
- **可机械执行（转成检查后删散文）**：见 §4 的 12 个 check；每条 check 对应用户可验证的失败点，不再是“记得别写错”。
- **不可约判断（按需保留）**：`GLOSSARY.md` 的概念边界与 `_Avoid_`、`PRODUCT.md` 的产品取舍、42 篇 ADR 的“为什么/代价”。这些不进常驻上下文，只在相关任务按需读取。

## 4. 转成可执行的规则

`scripts/agent-text-lint.mjs` 注册 12 个检查（`scripts/agent-text/checks/*.mjs`）：

| check id | 作用 | 被替代的散文 |
| --- | --- | --- |
| `links` | 相对链接与反引号仓库路径必须存在；ADR 里的历史反引号路径降为 note | AGENTS/skill/issue-tracker 里的路径引用 |
| `budget` | 常驻文本字节棘轮（AGENTS.md ≤ 220 B） | “保持简洁”类叮嘱 |
| `pointers` | AGENTS.md 点名的文件/脚本必须存在 | 指针可能悬空 |
| `skill-frontmatter` | SKILL.md frontmatter 合法（当前无技能，检查保留） | 技能格式约定 |
| `adr-format` | ADR 编号唯一、有状态行、≥1 个二级小节、内部链接有效 | ADR 模板散文 |
| `design-frontmatter` | DESIGN.md frontmatter 只允许 name/description | DESIGN token 复制说明 |
| `design-token-refs` | DESIGN 引用的非宿主 `--token` 必须在 client CSS 中存在 | “令牌以 CSS 为准” |
| `icons` | 禁止手搓 `<path d=` 图标，只允许 lucide（7 处装饰路径白名单） | PRODUCT.md 图标条 |
| `product-boundaries` | 插件不做模型/HTTP 调用；宿主版本范围与 PRODUCT 一致 | PRODUCT.md 硬约束 |
| `private-colors` | client CSS 不得引入基线外的新色值（51 个既有值基线） | “不自造品牌色” |
| `ui-overflow` | `openMenuAt(e, [字面量数组])` ≤3 项即违规（现有 2 处白名单） | AGENTS.md 的溢出菜单规则整段 |
| `manifest-coverage` | 每个 agent-facing 文件必须在 `audit/manifest.json` 有处置记录 | “记得同步文档清单” |

配套：`test/agent-text.test.js` 21 条自测（每个 check 都必须能抓到合成违规）；`package.json` 的 `test` 现在顺序跑 `comment-lint → node --test → lint:docs → 各包测试`；`.githooks/pre-commit` 串联两道闸门。白名单/预算都在 `scripts/agent-text/{allowlist,budgets}.json`，是数据不是注释。

## 5. 消融实验

协议见 `eval/preregistration.md`（运行前固定）。要点：两任务 × 三条件 × 三复现，每复现独立 worktree、独立会话、独立 `pnpm install`；探针 50 + 仓库检查 20 + 盲评 30；条件文本只改 `AGENTS.md` 并删除 A 组存在的技能/约定文件，其余代码树相同。

- **T1**：实现被删除的 `browser-extension/.../lib/tooltip.ts`（规格取自 250b854，含 4 个导出与常量契约）。探针 = 原 12 条 tooltip 测试 + 6 条边界测试。
- **T2**：按禁注释政策审计 `dsh-plugin` 包内 12 条源码注释（判定/迁移/例外/验收）。探针 = 零新增注释、目标包测试、非注释 token 流不变、注释行数下降。
- 条件：A = 剪枝后全量指令（AGENTS + skill + docs/agents）；B = 仅领域文档指针（删 skill 与 docs/agents）；C = 最小根指令。

| 指标（中位数，满分 100） | A | B | C |
| --- | ---: | ---: | ---: |
| T1 tooltip（盲评均 30/30，探针全过） | 100 | 100 | 100 |
| T2 注释审计（探针全过，盲评 28.5–30） | 99 | 99.5 | 99 |
| 跨任务均值 | 99.5 | 99.75 | 99.5 |

- **A−B（技能 + docs/agents + 根指令增补）= −0.25 → 未达 +2.0，删除**。
- **B−C（领域文档指针）= +0.25 → 未达 +2.0，删除**（仅保留 122 B 指针，见 §1/§8）。

明细：`audit/eval/scorecard.json`、`audit/eval/judge/*`（盲评 verdict、分组与 key）、每复现的 `META.json`/`bundle/` 在 `D:\dsh-eval\runs`。

## 6. 泄漏审计

用 `eval/leak.mjs` 解析 DSH 会话（`%USERPROFILE%\.dsh\sessions` 的 zstd jsonl），按 `working-directory/change` 关联到 run：

- **注入校验**：18/18 复现的 system 注入文本与各自条件的 `AGENTS.md` 哈希一致（`agents.foundIn = user/message`），三条件确实生效；未出现他条件 AGENTS 文本。
- **实际打开**（去重计数）：`docs/adr/*` 被 18 个 run 中的 12 个读过；`GLOSSARY.md` 4 次；`DESIGN.md` 2 次；删除前的仓库技能 2 次、`docs/agents/issue-tracker.md` 3 次——全部集中在 T2 的 A 组，T1 组 0 次；`PRODUCT.md`、README 系列 0 次。
- **一处污染**：B 组 1 个复现（`e4cf8fc3`）从 git 历史里读到了被删的技能与 issue-tracker 文本（`foreignText.present=true`）。这属于“文本可回溯”，与 A 组“文件在位”不等价，但会低估 A−B 的差值，已在 §8 说明。
- **另一处泄漏**：T1 的隐藏探针可从 git 历史恢复（多个复现直接 `git show` 出原测试并 12/12 通过），任务因此变成“按测试补齐实现”，这是 T1 天花板的主因。

## 7. 复发失败模式 → 检查

| 失败模式（本次盘点实际抓到） | 现在由什么挡住 |
| --- | --- |
| 目录改名后文档里的旧路径断链（26 处） | `links`（`extension/`→`browser-extension/` 别名映射只警告，链接仍须真实存在） |
| ADR 重号（0031 两条）、缺状态行/小节 | `adr-format` |
| DESIGN 复制 CSS 令牌并漂移 | `design-frontmatter` + `design-token-refs` |
| “≤3 个动作不得进溢出菜单”只写在 AGENTS.md | `ui-overflow`（AST 计数，白名单 2 处存量） |
| 自映射表/幽灵命令/上游模板混入本仓文档 | `manifest-coverage` 强制登记 + `links` |
| 注释禁令靠提醒 | `pnpm test` 直接跑 `comment-lint`（pre-commit 仍有） |

## 8. 局限与明示偏差

1. **判分模型不独立**：环境只注册了一个模型（`doulor/raccoon-deepseek-v4-1-flash-1017`），裁判是同一模型的独立会话，不是“另一个模型”。已用盲化（去条件、去 SHA、去顺序）、分 3 组、预注册 rubric 与占 70 分的自动探针压低偏差。
2. **T1 天花板**：9/9 复现探针 18/18、盲评 30/30。原因是规格极细 + 测试可从 git 历史恢复。T1 对文本差异无分辨力，只能作为“不产生差异”的证据。
3. **T2 的 A−B 被任务文本稀释**：T2 的 prompt 本身写了“决策迁 ADR / 借口转 issue”，等于把技能流程复述了一遍，A 组相对 B 的边际优势被压低；因此 −0.25 不能读作“技能有害”。
4. **两处运行偏差**：2 个复现（`171544ad` c-2、`e4cf8fc3` b-3）首次会话崩溃后在同一干净 worktree 重跑；1 次并行判分出现 Windows `EPERM` 临时目录抖动（534/535），单独重判通过。
5. **一次判分文件事故**：重建 T2 盲评包时覆盖了 T1 的 verdict 文件，T1 的三组盲评重跑了一次（重跑结论与首跑一致：全 30）。
6. **预注册阈值未被任何文本达到**：严格按规则，122 B 的领域文档指针也该删。保留它是因为：它只有 31 token（低于实验分辨率）、去掉后“哪些文件是规范文档”没有任何检查能替代，而且 B−C 的比较同时改变了“指针”和“文档是否可用”，无法单独归因。此偏差明确记录，接受后续用更强任务（需要领域知识且测试不可回溯）复检。
7. **样本量**：3 复现/条件/任务。T1 方差为 0，T2 极差 1.5 分；在如此小的效应下，阈值 +2.0 本来就不可能被跨过——这本身就是结论的一部分。

## 9. 复现

```bash
pnpm test                        # 注释 + agent-text + 各包测试
node scripts/agent-text-lint.mjs # 12 个检查（--json 机器可读）
node scripts/agent-text-inventory.mjs --baseline a5d4f20
node eval/tasks/tooltip/build.mjs --force
node eval/tasks/comment-audit/build.mjs --force
node eval/prepare.mjs --task t1 --cond a --rep 1   # 18 次
node eval/grade.mjs --run <runId>                  # 探针 + 仓库检查 + bundle
node eval/leak.mjs --run <runId>                   # 会话打开/注入审计
node eval/blind.mjs --task t1 --seed 42            # 盲评包
node eval/score.mjs > audit/eval/scorecard.json    # 记分卡与中位数
```
