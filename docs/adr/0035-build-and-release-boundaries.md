# 0035 客户端、开发沙箱与市场索引的交付边界

状态：已采纳；从既有实现迁移，不改变发布流程。2026-12-09 修订：开发沙盒降级为发版验收工具（`scripts/verify-install.mjs`，只验安装与网页版，不承担日常迭代）；索引工具删去格式 1 未定义的 `dist-tags` 处理，原第 4 条「指向未列出版本的标签不随索引分发」作废；发布名改为 `@jspi-fu/dsh-writing-desk`（原名在 npm 上已被他人占用）。下文「市场索引」一律按「插件索引」理解，其余条目不变。

2026-12-09 再修订：注释闸门从 GitHub Actions 移到本仓 `.githooks/pre-commit`（`pnpm install` 时启用），原 CI 工作流删除——GitHub Actions 账户被计费锁停，job 无法启动。

## 边界

- **客户端使用宿主的 React。** 发布物是宿主模块加载器可注册的 CommonJS 工厂，而非独立网页。React 留作外部依赖，样式随模块以文本交付；不用单独加载样式文件。全局工作台与创作模式的工具、技能作用域仍按 [ADR 0001](0001-writing-desk-architecture-and-harness-migration.md) 分开，预设通过本包导出的子路径从 profile 解析。
- **开发沙箱不读写日常 profile。** 插件重装、Web 启动都指向同一个隔离的 `DSH_HOME`。在 MSYS 下，传给 Windows 原生进程的主目录和本地包地址都要转成带盘符的路径，否则另一个进程可能把 `/d/…` 当成当前盘上的路径。
- **仓库区分维护的源码、本机参考材料和运行时文件。** GPL/AGPL 的参考工程不随主项目提交；这不同于有明确许可声明、跟随本项目维护的扩展 fork（[ADR 0009](0009-bridge-extension.md)、[ADR 0010](0010-dswritesync-wechatsync-fork.md)）。原生助手的 host manifest 含本机安装路径，注册器按当前环境重建，不能把开发机生成的那一份签入仓库（[ADR 0012](0012-bridge-native-messaging.md)）。
- **市场索引描述已经发布的包，而非当前工作树。** `npm publish` 后运行 `npm run index`。保留索引中手写的展示文案；版本、引擎范围和发布时间取自 npm。请求完整包元数据，因为精简响应没有 `time`。指向未列出版本的标签不随索引分发。先用 DSH 的市场校验器验证完整结果，再在同一目录写临时文件并改名，避免读者读到半份索引。
