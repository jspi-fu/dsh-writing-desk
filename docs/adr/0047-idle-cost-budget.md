# 0047 常驻开销预算：去掉冗余全量读、把轮询降级为兜底

状态：已采纳（2026-12-12）。本地应用常驻在用户桌面上，空闲时的文件 I/O 就是它的电费。本条记录四笔实测浪费与处理方式。

## 背景（都是实测，不是推测）

1. **一次自动保存读三遍全量。** `store.mutate` 里 `refresh` 读一遍、`persist` 核对冲突读一遍、包装层 `writeCatalog` 又 `store.read()` 一遍。第三遍纯属重复。编辑器自动保存约 700ms 一次，正文越长越贵。
2. **投递箱每 3 秒轮询。** 即使完全空闲也在跑：`digestInbox` / `digestReceipts` 各 readdir，`writeCatalog` 再读一遍 state。实测一轮空闲 digest 约 25 个文件系统调用，即约 500 次/分钟。
3. **本地助手每 1 秒扫描一次。** 单次 `scan()` 是 3 readdir + 1 readFile，永不停。
4. **每次状态推送都重新解析 catalog。** catalog 的 `at` 在每次 emit 前被读盘解析，而发件箱在发布任务期间抖动很密。

## 决策

| 事项 | 改法 | 实测收益 |
| --- | --- | --- |
| 自动保存的冗余读 | mutate 包装把结果 `state` 直接交给 `writeCatalog(store, state)`，不再让 catalog 自己读盘 | 一次保存的全量 `readDisk` **3 → 2 次**；catalog 引起的额外全量读 **1 → 0**（按 700ms 计约省 86 次/分钟） |
| 投递箱兜底定时 | 3s → 15s；`fs.watch` + 50ms 去抖仍是主路径，`digestAgain` 补跑语义不变 | 空闲轮次 **20 → 4 次/分钟（-80%）**，文件调用约 500 → 100 次/分钟 |
| 助手扫描 | 改为 `fs.watch` 驱动（outbox / receipts / catalog）+ 50ms 去抖 + **10s 兜底**，`recoverStaleClaims` 与 `pollCaptureResults` 语义保留 | 空闲 **4 → 0.4 次/秒（-90%）**，且无变化时不产生任何操作 |
| catalog 解析 | `readCatalogAt` 按 catalog.json 的 mtime+size 缓存解析结果 | N 次推送由 N 次全文读 **→ 1 次读 + N 次 stat** |

## 取舍

- **兜底定时一个都不删。** Windows 上目录 `fs.watch` 拿不到子文件事件是常态，watch 也可能在目录被替换后失联。事件驱动负责时延，兜底定时负责「一定会发生」。状态修订号（`catalogAt`）负责去重，所以兜底即使跑空也不会引发多余刷新。
- **监听 catalog 挂根目录、按文件名过滤，不直接 watch 文件。** catalog.json 是 `tmp` + `rename` 原子替换：直接 watch 文件会跟随旧 inode，替换后就失效。这是实施时的真实发现，不是防御性设计。
- **不引入内存缓存树。** 真源始终是磁盘上的那几个文件；缓存只允许出现在「同一进程、同一事件回合内」的局部（如本次的 mtime 缓存），不进长期状态。

## 验证边界

- 工作台 `node --test` 全量 560 项；命令为 `node --test`，连跑三次 0 失败。
- 各项前后量化见上表，均由实现者在临时目录里实测（文件操作计数）。
- **验证脚本必须结束整棵进程树。** 每一次 GUI 冒烟或真浏览器探针都会启动一个 DSH 实例和一个浏览器；只杀后台作业的外壳会让子进程变孤儿。实测代价：一个 headless Chrome 的 GPU 进程空转 82 分钟单核（累计 4941 秒 CPU），外加 8 个孤儿 DSH 服务各自跑着定时器与文件监听，把整机拖到内存只剩 2 GB、系统 CPU 21–29%。收尾用 `taskkill /T /F` 按树杀，交付前确认没有残留的 `node`、`chrome`、`DeepSeek Harness`。
- 空闲不重写目录：投递箱为空时 digest 不调用 `writeCatalog`（否则每 15 秒一次全量 `store.read()`）；只有真正消化出 import/tags 时才写，首轮启动补写一次。已由 `test/sync-contract.test.js` 的「空闲消化不重写目录」用例钉住。
- 负载说明：在三个子代理同时压盘时，既有 `host-events` 的 SSE 用例出现过两次 `EPERM` 抖动（rename 覆盖被打开的连接文件），三次空载全量复跑均为 0 失败。这属于测试对负载的敏感性，不是产品回归；测试侧已改为复用产品的 `writeJsonAtomic`（它本就带 EPERM/EEXIST 重试），不再手搓 write+rename。