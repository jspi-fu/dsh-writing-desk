# 预注册剪枝规则

预注册剪枝规则（运行前固定，不因结果修改）：

- 条件：A=当前全量指令（根 AGENTS.md + .agents/skills + docs/agents，剪枝后版本）；B=领域指令（根 AGENTS.md 换成只指向 GLOSSARY.md/docs/adr/DESIGN.md 的指针，删 .agents/skills 与 docs/agents）；C=最小根指令（≤10 行：安装/构建/测试/lint 命令 + 读代码）；三条件代码树相同，仅在指令文本上不同。
- 任务：T1 tooltip 模块实现（客观探针=原 12 条 tooltip 测试 + 定向边界探针）；T2 注释清理（客观探针=lint:comments 零新增 + 相关包测试通过 + 非注释行不变）。
- 计分：探针 50 + 仓库检查（测试/typecheck/lint:comments/文档链接）20 + 盲评 rubric 30，每复现 0–100；条件×任务取 3 次复现的中位数，跨任务取均值。
- 剪枝规则：某文本集合仅当其加入使总分中位数比其缺席高 ≥2.0 分才保留，否则删除；任一条件中从未被打开（transcript 无 Read/打开记录）的文档/技能一律删除；A−B 判 skills+docs/agents+根指令增补，B−C 判领域文档。
- 盲评：裁判只看任务、规范化 diff（去 branch/SHA）、探针与检查输出，看不到条件标签与顺序；复现编号随机化。
- 复现：每条件每任务 3 次，独立 worktree、独立会话，失败不重跑（记录为缺失）。
- 泄漏审计：解析 %USERPROFILE%\.dsh\sessions 下 zstd jsonl（node:zlib.zstdDecompressSync），按 cwd 关联 run，统计实际打开过的指令/文档文件；校验 system prompt 注入的 AGENTS.md 文本与条件一致。

## 条件定义

- A：使用基提交中的仓库现状指令（根 `AGENTS.md` + `.agents/skills/**` + `docs/agents/**`，即剪枝后版本）；不覆盖任何文本、不删除任何文件。
- B：领域指令。根 `AGENTS.md` 替换为只指向 `GLOSSARY.md`、`docs/adr/`、`PRODUCT.md`、`DESIGN.md` 的指针；删除 `.agents/skills/delete-comment/SKILL.md` 与 `docs/agents/issue-tracker.md`；其余代码树与 A 相同。
- C：最小根指令。根 `AGENTS.md` 替换为 ≤10 行的命令清单（安装/测试/typecheck/lint/build）与“先读代码与测试”；删除与 B 相同的两个文件；其余代码树与 A 相同。

## 本评测台的落地约定

- 三个条件由 `eval/prepare.mjs` 在 `eval/base/<task>` 之上物化为独立 git worktree；`startCommit` 记录在 `META.json`。条件文本来自 `eval/conditions/<cond>/`，A 不产生新提交，B/C 的提交只允许改根 `AGENTS.md` 并删除上述两个文件。
- 条件分支名使用内容短哈希，提交信息统一为中性文本，不暴露条件标签；条件与 ref 的映射只写在 `META.json`。
- 每个 run 在仓库外（默认 `D:\dsh-eval\runs`）独立执行 `pnpm install --offline --frozen-lockfile`，不使用共享 junction，避免 deps 校验中止与跨条件污染；run 目录名用中性随机短哈希，条件与复现只写在 `META.json`。
- T1 的 base 分支删除 `src/lib/tooltip.ts` 与其定向测试；base 同时删除 `eval/` 与 `audit/`（避免条件信息泄漏给被试），隐藏探针为原 12 条测试（`git show 250b854`）+ 6 条定向边界测试，评分时才临时拷入 worktree。
- T2 的目标是 `dsh-plugin` 包内 12 条源码注释（`src/*.js` 与 `native/helper.mjs`）；探针为 lint:comments 零新增、插件包测试通过、目标文件非注释行不变、注释行数下降。
- `grade.mjs` 只收集证据（探针与仓库检查通过/失败、原始输出、diff），不评分；`blind.mjs` 把 3 条件×3 复现随机排序并规范化 diff/SHA/run 路径，key 写在 judge 目录之外。
