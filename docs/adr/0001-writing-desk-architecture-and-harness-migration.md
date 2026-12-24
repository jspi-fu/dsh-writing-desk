# 图文创作台的架构归属与向 harness 迁移的方向

Status: 历史记录（2026-11-16 定案；实现路径已由 ADR 0012、0017、0038、0040、0051 取代，仅保留宿主边界定义）

## 宿主边界

- DSH 没有「原生 vs 插件」的能力墙：model adapter、tool registry、session log、agent loop 本身都是插件。边界是 **composition 边界**（谁进入 profile patch 层、拿到 core service 注入），不是能力边界。
- **seam**：Service Definition + Service Provider + Consumer 三角色，DSH 的扩展接缝。
- **bundle**：进入 profile patch 层、拿到 core service 注入的扩展单元；「原生」只意味着 composition 上的这个位置。
- **Agent Preset（模式）**：`ctx.agentPresets` 声明的 Agent 配置；把 tool/skill provider 插件挂进 preset 的 `plugins` 子列表，注册就落在该 preset 的 Cordis scope 层，其他模式看不到。`defineTool` 没有 scope 参数；`restrict({allow,deny})` 只裁剪全局工具，不是真隔离。
- 本项目中「原生」的精确含义：**进入 profile 默认 bundle 组合、消费 core service 注入**，而不是搬进某个特权核心。

## 后续

写作发生在 DSH 创作会话、工作台不做模型调用的方向仍有效；具体工具面、作品实体、发布语义与扩展接入面以现行 ADR 为准。最初的路线图与各阶段验收已执行完毕，不再作为现行口径。
