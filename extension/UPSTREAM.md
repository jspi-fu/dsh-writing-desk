# Upstream 基线

本目录是 [Wechatsync](https://github.com/wechatsync/Wechatsync) v2 源码的 vendored fork，作为 DSwritesync 的构建基座。

| 项目 | 值 |
| --- | --- |
| 仓库 | https://github.com/wechatsync/Wechatsync |
| 分支 | `v2` |
| Commit | `1230678434e180697e288106d9a9a4e11d84a028`（简称 `1230678`） |
| 版本 | 上游 `2.0.10`;本 fork `0.7.0`（`packages/extension/package.json` / `manifest.json`） |
| 复制日期 | 2026-11-19 |
| 后续同步 | `9bbf9572e31e16b7a79342f361974031116d41fb`（`v2`，2026-12-01），按内容移植，见文末「上游同步」 |
| 许可证 | GPL-3.0（见 `LICENSE` 与 `NOTICE`） |

## 保留的目录结构

```
extension/
  package.json              # pnpm workspace 根（构建脚本已改为 pnpm）
  pnpm-workspace.yaml
  pnpm-lock.yaml
  tsconfig.json
  LICENSE
  packages/core/            # @wechatsync/core
  packages/extension/       # @wechatsync/extension
```

- 上游 `packages/mcp-server/` 与 `packages/cli/` 均已移除（mcp-server 2026-11-19 并入当时的 CLI，CLI 2026-11-20 随 ADR 0012 整体退役，见文末）。
- 两个包的 `src/`、构建配置、`package.json`、`manifest.json`、`assets/`、`__tests__/` 均按上游原样复制，作为 vendoring 基线。
- 上游遗留物已删除（2026-11-22）：`packages/extension/test/test-sdk.html`（CDN + 内联脚本的旧测试页）、`ROADMAP.md`（上游路线图，「直接发布」条目与本项目「只到草稿箱」红线冲突）、`packages/extension/public/lib/`（reader 库重复副本，与 `src/lib/reader/` 字节一致，已收敛为单一份额并改由构建脚本从 `src/lib/reader/` 复制）。
- 源文件头与版权声明保持原样；vendoring 阶段未修改 upstream 源码。
- vendoring 阶段的唯一改动是根 `package.json` 的脚本与 `packageManager` 字段（yarn → pnpm）。之后的 DSwritesync 修改（品牌、侧栏、采集协议、i18n、清理）见 `NOTICE` 与 ADR 0010，均按 GPL-3.0 发布。
- `tsc` 已改为纯类型检查（tsconfig `noEmit`），不再把 `.js/.d.ts` 编译产物吐进 `src/`（上游遗留行为）；core 不再使用 tsup 构建（其产物从未被消费，包以 TS 源码形态被 extension 引用）。

## 复制时的排除项

按项目要求，以下内容未复制：

- `.git/`、`.claude*`、`.agents/`、`skills/`（上游仓库级工具配置）
- `node_modules/`、`dist/`、`*.zip`（构建产物与依赖）
- 根目录及包内的 `README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`（本项目后续自行撰写文档）
- 上游 `docs/` 与 `yarn.lock`（非构建必需）

## 私有 submodule（未检出）

上游 `.gitmodules` 声明了私有适配器 submodule：

```
[submodule "private-adapters"]
  path = packages/core/src/adapters/platforms/private
  url = git@github.com:wechatsync/wechatsync-private-adapters.git
```

- 本次复制时该 submodule 未检出，目录为空（gitlink `ec378eab262778ff5053d0ddf87451b7b821e516`）。
- 上游的私有闭源适配器仍未包含，也不能从公开源码补齐。
- 但小红书平台在 ADR 0010 修订（2026-11-19）中以**页面自动化**方式自研落地：`packages/core/src/adapters/platforms/private/xiaohongshu.ts` 是本仓库原创实现（随 GPL-3.0 源码分发），不是上游私有代码，也没有 submodule。

## 为什么保留 `@wechatsync/*` 包名

- 四个 workspace 包、`workspace:*` 依赖、Vite alias、tsconfig paths 与 manifest 构建链均按这些包名解析。
- 保留包名可以把与上游的 diff 控制在产品层（侧边栏、品牌、协议），便于后续合并 upstream 修复。
- 用户可见的 bin、manifest 名称、关于页会在 Phase 2 品牌化时改为 DSwritesync，不改变内部包名。

## 构建适配记录

- `package.json` 增加 `"packageManager": "pnpm@11.6.0"`。
- 根脚本由 `yarn workspace/workspaces` 改为 `pnpm --filter` / `pnpm -r`，命令语义与上游保持一致。
- `package.json` 中原有的 `pnpm.onlyBuiltDependencies` 已移除：pnpm 11 不再读取该字段。
- `pnpm-workspace.yaml` 的 `ignoredBuiltDependencies` 改为 pnpm 11 的 `allowBuilds: { esbuild: true }`，保留上游允许 esbuild 执行安装脚本的意图。
- 依赖安装与构建使用独立 pnpm workspace，不进入主仓库的 npm 依赖图。
## 桥从 CLI 平移为 Native Messaging(2026-11-20,ADR 0012)

- 上游 Wechatsync 没有「工作台桥」这一层;ADR 0010 阶段的桥是 CLI(`dswritesync serve`,WS 9527 + 握手 token),2026-11-20 起整体退役。
- 现行接入面:浏览器扩展 ↔ 本地助手(`native/helper.mjs`,主仓库 GPL-3.0 自研)经 Chrome Native Messaging(host `app.dswritesync.plugin`);扩展侧 `src/bridge/` 的 NM 客户端与 `BRIDGE_*` 消息面按协议事实与助手对齐,不拷贝任何上游或 StashDock 代码。
- 上游 `packages/cli` 目录随退役删除;WS/HTTP 端口、token、auth.json 概念不复存在,投递箱文件契约(inbox/outbox/receipts、原子 rename 认领、operationId 回执)不变。

## 收敛为工作台浏览器端(2026-11-24,ADR 0017)

扩展不再保留 Wechatsync 的独立产品面,只做「收录」与「投递执行」。合并上游时不要把下列内容带回来:

- 页面注入:`src/lib/fab.ts`、`src/sync-dialog/`(iframe 页面)、`src/components/sync-dialog/SyncDialog.tsx`,以及 `content/weixin.ts`、`content/weixin-editor.ts` 里的 FAB 与对话框 UI。两个公众号 content script 保留 `EXTRACT_ARTICLE` / `PREPROCESS_FOR_PLATFORMS` 处理器——通用提取器明确把公众号页交给它们。
- 独立同步:`SYNC_ARTICLE`、`TRIGGER_SYNC`、`OPEN_SYNC_PAGE`、`SYNC_TO_CMS` 消息,手工同步的平台选择/重试,以及 `lib/rate-limit.ts`(只服务于手工同步)。投递任务由工作台经 outbox 下发,`DeliveryPipeline` 直接调 `performSync`。
- 历史页:`popup/pages/History.tsx` 与 `syncHistory` 持久化;`popup/pages/HomeNew.tsx` 改为 `Dispatch.tsx`,只呈现工作台任务进度。
- 新增(本仓库自研,非上游):`lib/cms-id.ts`(自建站稳定 id)、`lib/cms-accounts.ts`(旧 `cms_<时间戳>` id 迁移)、`lib/targets.ts`(投递目标快照)。`background` 经本地助手把平台登录态与自建站元数据写进 `bridge/targets.json`。
- `src/platforms.js` 的静态表仍是 DSL 适配器的唯一来源;自建站 id 由扩展生成,工作台只接受 `targets.json` 里出现过的 id。

## 上游同步(2026-12-04,内容基线 `9bbf957`)

取数方式:本机 `git fetch` 到 GitHub 走 schannel 握手失败,改用 GitHub API(`/commits`、`/compare`)+ codeload tarball 取 `v2` 源码,再与 vendoring 基线做文件内容比对。

**不能 merge,只能按内容移植**:上游 `v2` 分支在本仓库复制之后重写过历史(`1230678...v2` 的 compare 显示 ahead 46 / behind 25),基线 commit 已不对应 `v2` 上任何一次合并,sha 与 patch 都不可直接套用。判定口径:只接「我们仍在维护的功能」对应的改动;比对方法是把上游 `packages/` 与 `1230678` 快照逐文件 diff(`--ignore-cr-at-eol`,避免工作区 CRLF 噪声),再按文件落到本 fork。

本次吸收:

| 改动 | 落点 |
| --- | --- |
| 少数派(SSPAI)适配器 | `packages/core/src/adapters/platforms/sspai.ts`、`platforms/index.ts` 导出、`__tests__/sspai.test.ts`;扩展 `packages/extension/src/adapters/index.ts` 注册、`lib/platform-names.ts`、`__tests__/sspai-worker.test.ts`;工作台 `src/platforms.js`、`client/en/core.js`、`test/bridge.test.js`、`README*` |
| WebP 上传前转 PNG/JPEG | `packages/core/src/lib/image-convert.ts`;阿里云适配器改为复用(上游同一改动),新增 WebP 用例 |
| 公众号错误码 200004 文案 | `packages/core/src/adapters/platforms/weixin.ts` 错误表 |
| 公众号草稿封面绑定 `fileid0` | 同上;取 `cropimage?action=crop_multi` 返回的 2.35:1 `file_id`,接在本仓库自研裁剪管线里(上游是「直传图片后回填 fileid」,不适用于我们的双比例裁剪) |

移植时按本仓库的禁注释约定删掉了上游源码注释;GPL 头与版权声明保持上游原样。

先前已吸收(2026-11-2x):知乎 LaTeX(`14841db`)、掘金封面与摘要(`06cad49`)、预处理消息超时与候选标签页上限(`598a879`);`lib/timeout.ts` 沿用本仓库实现(超时后 `finally` 清定时器),与上游语义一致。

不接的改动与理由:

- `packages/cli`(`setup` / `doctor` 体检、一键配对回调)、`content/api.ts` 配对页握手、`background` 的 `MCP_PAIR` / `mcp_keepalive`:CLI 与 MCP 已按 ADR 0012 / ADR 0017 退役,接入面是 Native Messaging 自动配对。
- `packages/mcp-server` 的 Streamable HTTP、`config.ts`、`rules.ts`、`ws-bridge` 改动:同上。其中 `rules.ts` 的平台标题上限与 `recoverable` / `agent_hint` 自愈错误码是**新能力**(我们回执只有 `error` 字符串),要落只能落在工作台预检与回执契约上,属独立议题,暂不移植。
- 遥测与 GA:适配器/服务层里的 `track*` 调用、`extension/package.json` 的 `check:ga` 打包门、`vite.config.ts` 的 GA 缺失告警。本项目移除遥测。
- 依赖独立产品面的 UI:`sync-dialog` 的进度加权与完成态、`TipBar` / `data/tips.json`、`popup/pages/HomeNew.tsx`、2.0.10 更新日志弹窗、平台数「30+」文案。这些页面按 ADR 0017 已删。
- 私有适配器 submodule 指针变更(头条字数统计、小红书 `#话题` 解析死循环):submodule 不可得;小红书是本仓库自研页面自动化适配器,不受其影响。

遗留:工作台单批投递上限 `MAX_DISPATCH_TARGETS` 已随平台数从 20 上调到 24(与回执保留条数同值,见 ADR 0031 修订),DSL 适配器现为 21 个,「一次投递到全部平台」重新可行。

## 小红书适配器:上游未开源,保留自研(2026-12-04 核查)

核查结论:上游没有可用的开源小红书适配器,自研实现保留。

- 私有 submodule `wechatsync-private-adapters` 未开源:`.gitmodules` 指向的仓库返回 404,`wechatsync` 组织只有 3 个公开仓库;公开历史里从未出现 `xiaohongshu.ts`(`34d41ce`「privatize adapters via git submodule」只加了 `.gitmodules` 与 gitlink,父提交的 `platforms/` 下 20 个适配器不含小红书);npm 上没有对应包;官方安装包里只有 minified 产物,没有源码与许可。
- 从产物读到的上游做法:同样需要 `tabs` API 打开创作者中心(报错原文「小红书发布需要浏览器 tabs API 支持」),图片走 `/api/media/v1/upload/creator/permit` + 直传 `ros-upload.xiaohongshu.com`,编辑器是长文 `publish/publish?target=article`(1 万字上限)。
- 因此换上游并不能去掉浏览器仿真,长文路线也不适合本项目「公众号图文成稿后多平台投递」的用法;保留 `packages/core/src/adapters/platforms/private/xiaohongshu.ts`(图文 `target=image`,只存草稿、不点发布,见 ADR 0010 修订与 ADR 0033)。
- 可选借鉴(未实施):把图片上传从喂页面 `input[type=file]` 换成 API 直传,减少 DOM 依赖。需逆向第三方接口并真机验收,风险与 ADR 0010 拒掉的 x-s 签名同级。
