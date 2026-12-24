# 0056 测试与提交边界

状态：已采纳并实现（2026-12-24）。修订 [0035](0035-build-and-release-boundaries.md) 的注释闸门范围、[0043](0043-gui-smoke-tests.md) 的测试层定位与 [0048](0048-self-healing-verification-processes.md) 的回收测试边界。

## 背景

当前 `pre-commit` 检查工作区而非暂存快照：把注释暂存后从工作区删掉仍可提交；工作区里未暂存的注释或未跟踪文件又会拦住无关提交。`pnpm test` 把同一个依赖 `HEAD` 的注释检查串进测试，导致同一份内容提交前和提交后结论不同。全量测试约 60–80 秒、类型检查约 13 秒，不适合每次提交；真实浏览器测试另有启动成本。默认测试还包含按全机进程标记回收的用例，以及会触碰现有 DSH 实例的 GUI 复用路径。注释棘轮则把第三方阅读器与工具指令一并计数，新文件连 `@ts-ignore`、SPDX 这类带机器含义的行都无法加入。

## 决策

- **提交钩子只评估暂存快照。** `pre-commit` 调用 `comment-lint --staged` 与 `agent-text-lint --staged`；前者比较 `HEAD` 与 Git index，后者从 index 读取全部文件。未暂存修改和未跟踪文件不参与提交判断。
- **检查分层。** `pnpm test` 只跑不依赖 Git 状态的仓库测试与所有子包测试；`pnpm verify` 依次跑 `pnpm test`、`pnpm typecheck`、当前工作树的注释检查与文档检查。GUI 真实浏览器测试保持独立命令，按改界面、改交互或发版触发。`pre-commit` 不跑测试，也不承担完整质量保证。
- **默认测试不触碰外部状态。** 测试只能清理或修改自己创建、带唯一归属的资源。回收逻辑用注入的进程表与终止函数测试决策；真实终止测试只确认本测试启动的 PID。写入式 GUI 用例拒绝 `DSH_GUI_URL`，只允许在自建临时实例上运行；只读 GUI 用例可显式复用。
- **注释棘轮只管第一方手写说明。** `browser-extension/packages/extension/src/lib/reader/Readability.js` 与 `reader.js` 是第三方 vendored 文件，不计入预算。带工具含义的指令按白名单豁免：shebang、TypeScript/ESLint/Prettier/Biome/Deno、覆盖率忽略、source map、SPDX 等；普通解释性注释、TODO 与新增的人工说明仍受只减不增约束。
- **源码文本断言只是接线检查。** 它们用来防漏 import、防旧入口回流，不作为界面行为正确的证据；重复与锁死实现写法的断言删除，新增行为覆盖优先写纯逻辑测试或真实浏览器回归。
- **本地钩子只是提醒。** `prepare` 会尝试把 `core.hooksPath` 指向 `.githooks`；已有其他 hooksPath 时不覆盖，并明确告警不会自动运行。`--no-verify` 与直接造提交仍可绕过；仓库当前没有远端 CI 兜底，因此不把它描述成不可绕过的保证。

## 代价与边界

- `pnpm verify` 约需 60–70 秒，适合提交前手动运行，不适合每次小提交自动执行。
- vendored 文件与指令白名单需要跟随依赖升级维护；白名单只豁免带机器含义的指令，不豁免其后的普通说明文字。`comment-lint` 仍会统计 vendor 文件的原始注释量，供审计查看。
- 本地钩子仍可能被跳过；如果将来恢复远端 CI，应把 `pnpm verify` 作为服务端入口，而不是复制 `pre-commit` 的快速子集。

## 验证

- `node --test test/comment-lint.test.js test/agent-text.test.js`：覆盖 staged 快照的漏放与误拦、机器指令与 vendor 豁免、重命名与非法引用。
- `pnpm --filter @jspi-fu/dsh-writing-desk test`：回收测试不扫描整机；GUI 写入用例在共享实例上跳过。
- `pnpm test` 984 项通过；`pnpm typecheck` 通过；`pnpm verify` 退出 0，本次约 61 秒。
- 在真实仓库用 `.githooks/pre-commit` 复现：暂存注释、从工作区删掉时拦截；仅未跟踪注释时不拦截。
