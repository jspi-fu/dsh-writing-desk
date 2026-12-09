# eval 评测台

- `prepare.mjs --task <t1|t2> --cond <a|b|c> --rep <1..3>`：建独立 worktree、物化条件文本、独立 `pnpm install`，写 `META.json`；run 目录 `D:\dsh-eval\runs\<8位随机>`（条件与复现只写在 META 中，base 工件不含 `eval/` 与 `audit/`）。
- `grade.mjs --run <runId>`：跑隐藏探针与仓库检查，产出 `bundle/{diff.patch,tests.txt,result.json}`，只收集证据不评分。
- `leak.mjs --run <runId>`：解析会话 zstd 文件，按 cwd 匹配 run，统计打开的指令/文档并校验注入文本，输出 `opens.json`。
- `blind.mjs --task <t1|t2>`：随机编号、去 branch/SHA/run 痕迹，输出 `judge-<task>/case-<n>.patch` 与 `.tests.txt`；key 在 `judge-key-<task>.json`，不交给裁判。
- `preregistration.md` 预注册规则；`tasks/*` 任务与探针；`conditions/*` 条件文本；`lib/*` 共享工具。

## 一轮实验

1. 剪枝提交后重建 base：`node eval/tasks/tooltip/build.mjs --force`、`node eval/tasks/comment-audit/build.mjs --force`。
2. 每条件每复现一次：`node eval/prepare.mjs --task t1 --cond a --rep 1`（共 18 次，打印 runId 与 worktree）。
3. 在打印出的 worktree 中开独立会话，把对应 `tasks/<task>/prompt.md` 作为任务。
4. 会话结束后：`node eval/grade.mjs --run <runId>`、`node eval/leak.mjs --run <runId>`。
5. 全部完成：`node eval/blind.mjs --task t1`、`node eval/blind.mjs --task t2`。

run 目录在仓库外、与 pnpm store 同卷；`META.json`、`opens.json`、`bundle/` 通过 `git info/exclude` 排除，prepare 后 `git status` 应干净。judge 目录只有 case 文件，key 单独存放。
