# 本地助手：Native Messaging 自动配对

Status: 已实现（2026-11-19 定案，2026-11-20 实现；推送生命周期由 ADR 0041 修订，目录由 ADR 0040 调整，许可由 ADR 0038 统一）

## 决策

| 事项 | 决策 |
| --- | --- |
| 通道 | **NM-only**：扩展 ↔ 本地助手，不保留 HTTP/WS 兜底通道；NM 不可用时走「复制 Markdown」降级。插件进程零网络面（DSH webServer 鉴权路由除外） |
| 固定扩展 ID | 扩展 manifest 增 `key`，锚定扩展 ID；unpacked 无 `key` 时 ID 随加载路径漂移，白名单无从建立 |
| NM host | 名 `app.dswritesync.plugin`；host manifest（`name`/`path`/`type`/`allowed_origins`）写盘与 HKCU 注册表写入由插件 `apply()` 进程内完成（`reg add` 逐浏览器 vendor 键，失败忽略、幂等重写）；新 Chromium 分支补 vendor 键清单即可 |
| 本地助手 | `dsh-plugin/native/helper.bat` + `helper.mjs`（零依赖 node 内置模块：投递箱三向读写 + argv origin 白名单复核 + outbox 内容分片）；`BRIDGE_*` 消息面按协议事实对齐，不拷贝扩展侧代码 |
| 消息上限 | host→Chrome 单消息 ≤1MB：任务下发拆「元数据列表 + 内容 ≤900KB 分片拉取」；Chrome→host 4GB，收进负载无压力。manifest 增 `nativeMessaging` 权限 |
| 离线收进 | 收进经 helper 原子写 inbox，即刻持久化；DSH 关闭时扩展提示「DSH 启动后出现在灵感墙」，不降级为复制 Markdown（NM 不可用才降级） |
| 离线去重 | bridge 消化层按规范化 URL 去重（去 fragment/尾斜杠/`utm_*`/`fbclid`/`gclid`），只作用于收进来源 item；`operationId` 幂等与 `bridgeSeen` 不变 |
| 设置页 | 工作台设置页显示「配对状态 + 安装浏览器扩展指引」；扩展设置页显示 NM 连接状态（已配对/未配对 + last error） |

## 不做

- 不做 HTTP/WS 兜底通道、不做扩展端离线 pending 队列。
- 不做注册用可执行文件（注册在插件进程内完成）；不做 Firefox/Safari 与 macOS/Linux helper（v1 仅 Windows `.bat` + Chromium 系）。
- 不让扩展持有宿主凭证；不动投递箱契约。

## 验收要点

1. 插件已装、DSH 启动：HKCU 出现各 vendor 的 `app.dswritesync.plugin` 键指向 host manifest；加载带 `key` 的扩展后 NM 状态「已配对」，全程零 token 零粘贴。
2. DSH 关闭时收进落 inbox，启动后灵感墙出现卡片；同 URL 重复收进不产生第二张卡。
3. 投递大文章（含多图）分片拉取完整还原，单分片失败重试，不静默截断。
4. DSH 换安装路径后启动一次注册自愈；双宿主进程并发下文件协议原子认领 + `operationId` 幂等，无重复卡片或重复投递。
5. helper 缺 node / NM 被策略禁用：扩展显示明确错误与「复制 Markdown」降级，不丢内容。

## 后果

WS 端口、token、auth.json、EADDRINUSE、WS 保活等概念全部消失；配对锚点 = 扩展 ID + NM 注册表；威胁模型收敛到「本机用户权限进程可信」，NM 调用方校验有浏览器内核背书。NM 调试不透明，helper 写环形日志到 bridge 目录，连接状态带 last error。
