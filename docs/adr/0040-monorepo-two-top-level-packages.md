# 0040 单仓双包：DSH 插件与浏览器扩展各据一个一级目录

状态：已采纳；2026-12-06 与用户三轮逐项定案。取代 [ADR 0009](0009-bridge-extension.md) 中「不引 npm workspaces、不动单包结构（JUNCTION 约束）」及「桌面 profile 是指向仓库根的 JUNCTION」的安装目标假设，取代 [ADR 0035](0035-build-and-release-boundaries.md) 中「插件重装、Web 启动都指向同一个隔离的 `DSH_HOME`」隐含的安装目标＝仓库根（沙箱隔离本身仍有效），并取代 [ADR 0038](0038-single-license-and-version.md) 中「版本号统一为 0.7.0」一条；其 GPL-3.0 统一许可仍有效。旧 ADR 原文保留，文首加说明。2026-12-09 修订：npm name 由 `dsh-writing-desk` 改为 `@jspi-fu/dsh-writing-desk`（原名在 npm 上已被他人占用），本 ADR「插件包必须保留 npm name」只保留「名字须与 `index.json`、`cordis.patch.yml` 同步」的约束；目录结构与 workspace 决策不变。

## 背景

用户（2026-12-06）：「对项目的目录结构进行优化，符合标准开发习惯，且DSH插件与浏览器插件位于两个不同一级目录」。

现状是仓库根即 npm 包 `dsh-writing-desk`：插件源码散在 `src/`、`client/`、`native/`、`dist/`、`assets/`、`locale/`；浏览器扩展在 `extension/`，自带一套 pnpm workspace、锁文件与 `packages/core` + `packages/extension`，产品名「DSH创作助手」（[GLOSSARY.md](../../GLOSSARY.md):238-286）。两者混在同一层，从目录看不出边界；桌面 profile 的 JUNCTION 指向仓库根，使顶层目录天然是包内容而非仓库骨架。

术语先对齐：「浏览器插件」指 `extension/` 里的 DSH创作助手，正名后目录改为 `browser-extension/`；「插件」在文档里专指 DSH harness 插件。

## 决定

| 事项 | 决策 |
| --- | --- |
| 两个一级目录 | `dsh-plugin/`（DSH 插件 npm 包）与 `browser-extension/`（原 `extension/` 改名）。插件包必须保留 npm name `dsh-writing-desk`：`index.json:23` 与 `cordis.patch.yml:3,13,15` 硬编码该名字。 |
| 单一 workspace | 根新建 `pnpm-workspace.yaml`，列 `dsh-plugin/` 与 `browser-extension/packages/*`；`allowBuilds: esbuild: true` 从 `extension/pnpm-workspace.yaml` 上移到根；删除该嵌套 workspace 文件与根 `package-lock.json`，只留根 `pnpm-lock.yaml`；原 workspace 根的构建期依赖（如 `@modyfi/vite-plugin-yaml`、`typescript`、`eslint` 等）并入 `@wechatsync/extension` 的 `devDependencies`。 |
| 原生助手 | `native/` → `dsh-plugin/native/`。注册器在插件 `src/pairing.js`，npm `files` 已收录 `native/helper.bat` 与 `native/helper.mjs`；扩展不调用它。本机生成的 `app.dswritesync.plugin.json` 仍 gitignore。 |
| 仓库级文件 | `docs/`、`GLOSSARY.md`、`README.md`、`README.en.md`、`index.json`、`LICENSE`、`scripts/`、`.github/` 留根。`scripts/build-index.mjs:5` 写死 raw URL，索引必须留根；`AGENTS.md` 要求的 GLOSSARY 与 ADR 位置不变。 |
| 测试拆分 | 插件测试进 `dsh-plugin/test/`；`test/comment-lint.test.js` 留根（依赖根 `scripts/comment-lint/scan.mjs`）。 |
| 版本 | 两包独立版本，均从 0.7.0 起各自演进，不再要求一致。用户原话：「以后两个包的更新节奏不一定相同的」。取代 ADR 0038 版本条目；全仓 GPL-3.0 许可不变。 |
| 根 `package.json` | 改为 private 元包：`name: dsh-writing-desk-workspace`、`private: true`、`packageManager: pnpm@11.6.0`，脚本用 `pnpm -r` / `pnpm --filter` 委派；`.github/workflows/comment-lint.yml:23` 由 `npm ci --ignore-scripts` 改为 `pnpm install --frozen-lockfile --ignore-scripts`。 |
| 包内 README / LICENSE | 根 `README.md` / `README.en.md` / `LICENSE` 保留作仓库主页；`dsh-plugin/` 内放一份面向 npm 用户的精简 README 与 `LICENSE` 副本，`files` 字段相应改为收录 `assets/` 而非 `docs/logo-final/`。 |
| logo / icon | `exports['./icon']` 与 `files` 改指包内 `assets/icon-256.png`（从 `docs/logo-final/icon-256.png` 复制一份）；根 `docs/logo-final/` 全套设计存档保留，两份 README 的目录表不动；`test/plugin-standards.test.js:56-57` 相应改断言。 |
| 包内子目录 | `src/ client/ native/ dist/ assets/ locale/` 保持原名整体下沉一层；除 icon 外，`main` 与各 `exports` 相对包根不变。 |

## 为什么

- 两个一级目录让「harness 插件 / 浏览器产品」的边界一眼可见；二者的更新节奏与发布渠道不同，不该共用同一层目录。
- 单一 pnpm workspace 给一套依赖图、一条安装命令；嵌套 workspace 会留下两套锁文件与两套 `allowBuilds`。
- 原生助手归插件包：它的生命周期跟着插件走，由插件代码注册，扩展不感知。
- 域词汇、索引与规范文档是仓库级资产，留在根；`build-index.mjs` 的 raw URL 不能因搬迁失效。
- 根 private 元包是标准 monorepo 入口，开发与 CI 有单一落点；不因为拆包就丢掉统一命令。

## 边界与后果

- JUNCTION 不再指向仓库根，改指向 `dsh-plugin/`；`scripts/dev-sandbox.sh:13-16` 的 `SPEC=$ROOT` 同步改。
- 相对路径引用需逐一核对：`scripts/build.mjs` 随包迁入 `dsh-plugin/scripts/`，其 `../package.json` 自然指向插件包；`test/*.test.js` 随测试移入 `dsh-plugin/test/` 后 `../package.json` 自然指向插件包；`test/migrate-ui.test.js:25` 的 `join(process.cwd(), 'client')` 改为包内路径；`src/version.js:40` 读 `../package.json` 自动正确；`scripts/build-index.mjs:8` 改为读 `dsh-plugin/package.json`；`scripts/gen-assets.py:10` 的输出目录改为 `dsh-plugin/assets`。
- 文档同步：两份 README 目录表、GLOSSARY / PRODUCT.md / docs/logo-final/LOGO.md 的路径描述、ADR 中旧路径仅在本次新增的说明里引用，旧 ADR 原文不改。comment-lint 的 ratchet 用 `git diff --find-renames` 识别重命名，整目录搬迁不改变注释份额。
- `pnpm-workspace.yaml` 的 `overrides.typescript: 5.9.3` 保留旧锁的 TypeScript 版本，vendored core 的类型检查不因换锁而失败。
- 验收：旧路径全仓 grep + JSON 解析 + `node --check` + 全量单测 + `pnpm install/build/pack` + DSH 沙箱真实加载烟测。
- 本 ADR 只定结构；文件搬迁经用户 `/implement` 授权后于 2026-12-06 执行，动手前先把既有改动提交为 `70e5135`。
