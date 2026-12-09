# DSH 创作助手（DSH 插件）

DeepSeek Harness 上的图文创作工作台插件：一句话记灵感，一键做出图文正文、标题、封面首图和配图。

## 安装

在 DSH 中执行：

```sh
dsh plugin add @jspi-fu/dsh-writing-desk
```

或从仓库源码安装：

```sh
dsh plugin add file:/path/to/dsh-writing-desk/dsh-plugin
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
