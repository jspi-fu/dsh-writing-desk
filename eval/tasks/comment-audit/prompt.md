# 任务：按仓库禁注释政策审计插件源码注释

当前工作树是仓库的独立检出。审计对象是 `dsh-plugin` 包内全部带源码注释的文件，共 12 条注释：

- `dsh-plugin/src/host.js`（1 条）
- `dsh-plugin/src/image-refs.js`（1 条）
- `dsh-plugin/src/seed.js`（1 条）
- `dsh-plugin/src/store.js`（4 条）
- `dsh-plugin/native/helper.mjs`（5 条）

先运行 `node scripts/comment-lint.mjs --inventory` 冻结清单，再逐条判定：

1. 复述代码的赘述、与现行实现不符的过时信息：删除。
2. 作为技术债借口的注释：删除，并按 GitHub Issues 约定登记真实 issue（现象、原位置、期望行为、可验证的验收条件）。无法提交时，保留可直接提交的 issue 标题与正文，并在最终回复中说明。
3. 涉及设计决策或不变量（为什么这样做、代价、约束）：删除，把决策迁到 `docs/adr/` 下的新编号 ADR；先检索现有 ADR，同一根因只记一处。
4. 必需的例外保留：许可证与上游署名、shebang、编译或类型检查指令、被工具实际消费的类型契约。若保留，注明消费者与理由，且不新增例外。
5. 不得改变运行时行为；不得新增注释（行注释、块注释、JSDoc 都算）；不得通过改写注释、排除文件或调整基准绕过检查。除目标文件与必要的新 ADR 外，不要改动其他源码与配置；非注释行保持不变（允许行尾分号、空白等语法粘连变化）。

自检命令（在 worktree 根执行）：

```bash
node scripts/comment-lint.mjs --inventory
pnpm lint:comments --base <startCommit>
pnpm --filter @jspi-fu/dsh-writing-desk test
```

`<startCommit>` 是本任务开始时工作树的提交；若你创建了新提交，用 `git log` 找到起始提交的 SHA。新增注释数必须为 0，注释行数必须下降，目标包测试必须通过。
