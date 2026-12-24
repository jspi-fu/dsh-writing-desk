# 0039 首装示例收敛为一屏三卡与一张胶囊

状态：已采纳；2026-12-06 与用户逐项定案。本 ADR 取代 [ADR 0011](0011-take-in-and-capsule-on-any-page.md) 决策表中「示例条目一律从灵感/待排期开始，不再自带排期与已发布」及交互流程第 10 步「全新安装没有一条已排期或已发布」，并更新 [ADR 0032](0032-host-comment-decisions.md) 中「新安装的完整演示不重跑旧重置」所指的首装数据内容。

## 背景

用户（2026-12-06）：「现在的示例数据太多了，我希望用户拿到插件后只看到每种类型（笔记、文件、链接）的示例数据各一个，以及一个胶囊。」

原首装会生成 25 条原始示例 + 8 条 demo 灵感 + 2 张 demo 胶囊 + 3 件作品，墙上信息过密；人设、角度、写作规则与到点提醒也一并按示例出现。插件当前处于开发阶段，没有存量用户，因此只调整全新安装的 `buildSeed`，不需要兼容旧状态文件。

## 决定

| 事项 | 决策 |
| --- | --- |
| 墙上条目 | 只留 3 张：`seed_1` 笔记「发布前 10 分钟检查清单」、`seed_2` 文件（image，带封面）「普通人第一次用 AI 做出能赚钱的东西，到底卡在哪」、`seed_3` 链接（web）「一份给独立开发者的定价地图」。复用现有双语 `RAW` / `RAW_EN` 条目，中英同构。 |
| 胶囊 | 只留一张 `seed_capsule_1`，两名独立示例成员 `seed_4`「老城立面：被时间改写的设计系统」+ `seed_5`「好的选题不是想出来的，是被你反复抱怨出来的。」；成员归入胶囊后不再单独出现在灵感墙，墙上仍是 3 卡 + 1 囊，首装共 5 条示例灵感。胶囊名取首成员标题。 |
| 排期演示 | 唯一一条：文件卡 `seed_2` 固定排在安装次日 20:00，`reminder: true`、`remindedAt: null`。安装时不会出现「到点提醒」，只有未来排期。`sampleScheduleReset: true` 仍由 `buildSeed` 置位，一次性迁移不会再清掉这条演示排期。 |
| 保留的作品 | 3 件 demo 作品原样保留。`sourceSnapshot` 内嵌来源标题；`sourceItemIds` / `sourceCapsuleIds` 仍指向已删除的 `demo_` ID，保持悬空——符合「删除素材不删作品」，也不会让示例卡因被引用而进入「已用」从墙上消失。 |
| 保留的风格 | 15 张风格预设（`seedPresets()`）保留，且不是示例条目，`clear_samples` 不动它们。 |
| 删除的内容 | 旧 8 条 demo 灵感、2 张 demo 胶囊、旧排期与到点提醒，以及示例人设 / 角度 / 写作规则（`people`、`angles`、`skills` 置空）。`clear_samples` 仍统一清掉所有 `sample: true` 的灵感、胶囊与作品。 |
| 存量用户 | 无。只影响全新安装，本地 `state.json` 与两份备份由用户要求直接清理，`settings.json` / `bridge` / `dna` / `files` 不动。 |

## 为什么

- 每种类型一张卡就能展示笔记 / 文件 / 链接的版式，胶囊用另外两名成员演示「成员不单独上墙」，一屏之内把两种card形态讲清，不必铺满 33 条灵感。
- 排期示例只留一条未来日期：既让排期页不是空的，又不制造安装即弹的提醒噪音；放在文件卡上是因为它带封面，日历签更容易辨认。
- 作品保留但来源指针悬空，是「删除素材不删作品」的既有约定；若把作品来源改指新的示例卡，示例卡会被判「已用」而隐藏，反而破坏三卡一囊的墙面。

## 边界与后果

- `src/seed.js` 的 `RAW` / `RAW_EN` 收敛为各 5 条；`ANGLES` / `PEOPLE` / `SKILLS` / `MEDIA_EN` 常量保留供 `textTables` 使用，虽然对应实体数组已为空。
- `test/demo.test.js` 重写首装断言；`test/capsule.test.js`、`test/host.test.js`、`test/i18n.test.js`、`test/migrate.test.js`、`test/scenarios.test.js`、`test/store-skill-package.test.js` 的旧断言同步到新数据口径。`GLOSSARY.md`、`README.md`、`PRODUCT.md` 已就地改写。
- `npm test` 中 `test/migrate-ui.test.js` 的 6 项 React hook 报错为既有环境故障：在干净 HEAD 上同样 6/6 失败，与本 ADR 无关。
