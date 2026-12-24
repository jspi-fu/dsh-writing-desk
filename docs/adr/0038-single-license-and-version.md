# 0038 全仓统一 GPL-3.0

状态：已采纳；2026-12-05 与用户确认，取代此前 ADR 中关于「主仓库 MIT / 扩展 GPL-3.0」的双许可安排；版本号与包名以 ADR 0040 为准。

## 决策

- **许可统一为 GPL-3.0。** 根、插件包与浏览器扩展树的 `LICENSE` 均为 GPL-3.0 全文；各包 `package.json` 的 `license` 字段、README（中英文）、`GLOSSARY.md`、`browser-extension/README.md`、`browser-extension/NOTICE` 与本地助手的许可声明同步。版权署名保留在 README 页脚。
- **为什么是 GPL-3.0。** 浏览器扩展树为 GPL-3.0，未经彻底重写不能改授 MIT；反过来 MIT 代码可以合法改授 GPL-3.0。因此统一到 GPL-3.0 是不重写现有代码的合法路径。
- **第三方组件许可不变。** `browser-extension/NOTICE` 与 `dsh-plugin/THIRD-PARTY-NOTICES.md` 列出的第三方组件保留各自许可；依赖包的 `license` 元数据不改动。
- **此前 ADR 的许可段落以本 ADR 为准。** 早期 ADR 中「主仓库 MIT」的表述均为历史记录，不再作为现行许可依据。
- **后果。** 分发任何发布物（npm 包或扩展产物）都按 GPL-3.0 履行源码提供义务；README 与 `browser-extension/NOTICE` 已写明这一点。
