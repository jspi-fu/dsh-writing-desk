# 0058 单一文风落 md 真源与声纹作用域

状态：已采纳，待实施（2026-12-24）。修订 [ADR 0055](0055-unified-voices-and-binding-manager.md) 的存储与入口归属、[ADR 0022](0022-style-card-click-edits.md) 的卡面动作、[ADR 0054](0054-platform-bound-voices.md) 的旧内容风格与绑定入口遗留，并补充 [ADR 0028](0028-session-handoff-by-gesture-and-quote.md) 的 skill 注入与请求句规则。

## 背景

ADR 0055 定下「只有一种文风」，但 Store 仍以 `isUserStyle = !preset && !sample` 区分存储：只有提炼出的文风写 `styles/<id>.md`，6 张初始文风及其 `platforms` 绑定只存 `state.json`。页脚与编辑弹窗宣称「风格与规则都是能直接改的 md 文件」，外部手改初始卡 md 不生效，与 PRODUCT 的「文件是契约」冲突。

入口重复且规则不一致：每张文风卡都有「设为默认」按钮、绑定管理弹窗顶部有默认文风下拉、Hero 名字不可点，默认切换有三处入口且静默无提示；改绑平台在绑定管理弹窗即时生效，在文风编辑弹窗又要弹确认框。模型侧有两份同名 `writing-desk-rules`：磁盘全局规则文件 frontmatter 的 `name` 也叫 `writing-desk-rules`，但零文风卡；创作模式的 provider 同名动态生成，优先级未定义。各任务 skill 正文只写「先读 `../shared/context.md`」，注册时只注入 `SKILL.md` 正文、不内联上下文，正文也没有任何一处要求读取目标稿的 `style.voice`；`context.md` 却写腔调「只从 writing-desk-rules 取得」，而完整 `voice` 只在 `writing_desk_read` 返回。`craft` 路由表未区分「改成某平台风格」走 `rewrite` 还是 `polish`，可能直接覆盖通用稿；审读与选段引用签也缺少明确手势与条目定位。

## 决策

- **所有非示例文风统一落 styles/<id>.md。** `isUserStyle` 改为 `!sample`；frontmatter 保存 `name`、`icon`、`color`、`platforms`、`preset` 等元数据；`state.json` 不再存非示例文风卡正文副本，只保留 `activeStyleId`、`siteIcons`、`styleProposals`、`knownSites` 等真状态。首次升级时把 `state.json` 中现有初始卡（含用户改过的正文、名字、颜色与绑定）写出 md；若同名 md 已存在则以磁盘为准，且 `platforms` 冲突时报可读错误、不静默抢绑；先写 md 成功再更新 state，沿用备份机制。迁移后外部手改任何 md（含 `platforms`）重启生效。
- **一事一家。** 默认文风只在风格页 Hero 一处切换（「更换」，带轻提示说明只影响通用稿与未绑定平台）；文风卡删除「设为默认」按钮，默认卡只显只读「默认」标签；卡面精简为三层（名字、负责平台中文摘要、试音句），删除卡面 `summary` 行（仍保留在源文件与 `style.voice`）。Hero 的贴内容、贴链接、从作品提炼三按钮合并为一枚「提炼文风」，面板内保留三页签。文风编辑弹窗平台区改为只读中文胶囊加「去调整平台绑定」跳转，删除弹窗内横滑选择器与改绑确认框；「恢复默认」文案写明保留颜色与平台绑定；非确认型表单弹窗不重复放底部「取消」。
- **平台绑定管理是唯一改绑场所。** 顶部默认下拉改只读说明；平台项改为「favicon + 中文名」胶囊；改绑与解绑即时生效、原子、可撤销，不弹确认框；toast 写明平台名与去向并放在不遮托盘的位置；空行写「未专属平台」，底部托盘叫「未绑定平台」；搜索命中显示命中数并高亮匹配胶囊；扩展离线或快照缺失时已绑站点凭本地缓存继续显示并标状态、允许解绑（与 [ADR 0059](0059-platform-limits-snapshot-and-draft-tags-digest.md) 一致）。
- **声纹作用域。** 新建或按平台重写使用目标当前绑定文风的完整 `voice`；润色、选段与处理审读保持当前稿既有声纹，不因改绑串味。provider 规则里的 `platformsLine` 去掉「自建站一律默认」「未绑定平台使用默认文风」误导句，改为「适用平台：…」或「未专属平台」。
- **消除同名 writing-desk-rules。** 磁盘全局规则文件 frontmatter 的 `name` 改为 `writing-desk-voice`（目录不变，旧文件迁移）；创作模式 provider 继续使用 `writing-desk-rules` 动态生成含文风与规则的内容，两者不再同名。
- **任务 skill 注入内联稿件上下文。** 注册任务 skill 时把 `SKILL.md` 正文与 `shared/context.md` 一并作为 `content` 注入，磁盘文件仍各自受 2500B 预算。`context.md` 等量改写：全局规则读 `writing-desk-rules`，具体腔调 `voice` 与平台硬限制 `limits` 读 `writing_desk_read` 返回；写明声纹规则；多目标改写逐个 `draftId` 分别读取并写回同一 `workId`，用户点名平台时用该平台 ID 建或改平台稿，不回落覆盖 `general`。
- **路由消歧。** `craft` 路由表明确「改成另一平台风格或发到另一平台」走 `rewrite`，不走 `polish` 覆盖当前稿；`rewrite` 写明读取目标 `style.voice` 与 `limits`、多目标处理与 `sourceDraftId + sourceRev` 使用条件；`polish` 保持原声纹只改授权范围。
- **引用签与继续创作归属。** `workRefLine` 空标题退为「未命名作品」；`draftLabel` 调用统一传完整 `targets`；胶囊签带胶囊 ID；选段签补修改任务手势；审读发现签带 `draftId`、条目定位与建议要点并搭配修改手势，回既有会话与新建会话共用归属会话选择器。继续创作菜单只列明确归属当前稿的最近 3 个会话（带标题或时间摘要）与新对话；归属不明的作品级会话保留给从作品提炼汇总，不混入当前稿对话。

## 代价与边界

- 初始文风不再只存 `state.json`；磁盘与内存不一致时以磁盘为准，首次迁移遇冲突需用户处理后才能继续。
- 全局规则文件 frontmatter 改名后，引用旧名的旧会话需重新加载；provider 名不变。
- 内联 `context.md` 让每个任务 skill 多注入约 1.3k 字，是确定性的上下文成本。
- 审读与选段签的手势与内容变化需同步 skill 断言测试。

## 验证

- 单测：初始文风与提炼文风都落 md；迁移幂等且保留用户改动与绑定；手改 md 的 `platforms` 重启生效；磁盘规则与 provider 不再同名；`context.md` 与各 `SKILL.md` 不超 2500B 且包含 `voice`、`limits` 与路由断言；审读与选段签文本断言。
- GUI：Hero 是唯一改默认入口；卡面无「设为默认」；绑定管理改绑 toast 含平台与去向、撤销恢复且不遮托盘；扩展离线时已绑站点仍显示并标状态。
