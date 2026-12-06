# 0038 全仓统一 GPL-3.0 与版本号 0.7.0

状态：已采纳；2026-12-05 与用户确认，取代此前 ADR 中关于「主仓库 MIT / 扩展 GPL-3.0」的双许可安排。

- **许可统一为 GPL-3.0。** 根 `LICENSE` 换成与 `extension/LICENSE` 相同的 GPL-3.0 全文；根 `package.json` 的 `license` 字段改为 `GPL-3.0`；README（中英文）的徽章、目录说明、页脚、`GLOSSARY.md`、`extension/README.md`、`extension/UPSTREAM.md`、`extension/NOTICE` 与 `native/helper.mjs` 的许可声明同步。版权署名保留在 README 页脚。
- **为什么是 GPL-3.0 而不是 MIT。** `extension/` 是 Wechatsync v2（GPL-3.0）的 vendored fork，未经彻底重写不能改授 MIT；反过来 MIT 代码可以合法改授 GPL-3.0。因此统一到 GPL-3.0 是唯一不需要重写上游代码的合法路径。
- **边界不变。** `参考项目/` 已 gitignore，是本机研究材料，其中的 AGPL-3.0 / MIT / UNLICENSED 不是本仓库的授权，不改动；`extension/NOTICE` 列出的 Apache-2.0 等第三方组件保留各自许可；`package-lock.json` 中依赖包的 `license` 字段是第三方元数据，不改动。
- **此前 ADR 的许可段落以本 ADR 为准。** [ADR 0009](0009-bridge-extension.md)、[ADR 0010](0010-dswritesync-wechatsync-fork.md)、[ADR 0012](0012-bridge-native-messaging.md)、[ADR 0016](0016-vendored-wechat-formatting.md)、[ADR 0024](0024-work-editor-and-templates.md)、[ADR 0026](0026-preview-as-publish-token-templates.md)、[ADR 0035](0035-build-and-release-boundaries.md) 及 `docs/research/`、`docs/specs/` 中的「主仓库 MIT」是历史记录，保持原文，不再作为现行许可依据。
- **版本号统一为 0.7.0。** 覆盖根 `package.json` 与 `package-lock.json`、`index.json`、`extension/package.json`、`extension/packages/core/package.json`、`extension/packages/extension/package.json`、`extension/packages/core/src/index.ts` 的 `VERSION` 常量，以及 `extension/packages/extension/manifest.json` 与其 `dist/` 副本。`extension/UPSTREAM.md` 中的 `2.0.10` 是上游 provenance，保留原值。
- **后果。** 分发任何发布物（npm 包或扩展产物）都按 GPL-3.0 履行源码提供义务；README 与 `extension/NOTICE` 已写明这一点。版本号统一后，`npm run index` 重新生成的索引条目应与 `package.json` 一致。
