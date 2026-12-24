# DSH 创作助手（DSH 插件）

DeepSeek Harness `>=0.4.0-alpha.1 <0.5.0-0` 上的图文创作工作台插件：一句话记灵感，在创作会话里写成图文，在书桌上改稿、排期，投递到平台草稿箱。只依赖 DSH 官方包，不需要安装其他社区插件。

## 安装

从仓库源码安装（根 README 有完整步骤）：

```sh
dsh plugin --profile desktop add link:/path/to/dsh-writing-desk/dsh-plugin
```

## 开发

本包位于单仓的 `dsh-plugin/` 目录，依赖由仓库根的 pnpm workspace 统一管理：

```sh
pnpm install
pnpm --filter @jspi-fu/dsh-writing-desk build
pnpm --filter @jspi-fu/dsh-writing-desk test
```

## 文档

- [仓库主页与完整说明](https://github.com/jspi-fu/dsh-writing-desk#readme)
- [术语表](https://github.com/jspi-fu/dsh-writing-desk/blob/main/GLOSSARY.md)
- [架构决策记录](https://github.com/jspi-fu/dsh-writing-desk/tree/main/docs/adr)

## 许可

GPL-3.0，详见 [LICENSE](LICENSE)。
