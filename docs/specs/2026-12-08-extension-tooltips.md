# 浏览器扩展提示框接入项目风格

## 问题与已查事实

- 扩展侧栏的说明性提示全部是原生 `title`：连接状态、设置、丢弃账号、测试连接、站点名、刷新、只读地址、复制 Markdown、下载压缩包、同步结果消息，共 10 处 DOM 提示。另有 6 处 `title=` 是 `<PageHeader>` / `<Section>` 的组件 prop，不是提示框，不在本次范围。
- 原生 `title` 的呈现由浏览器决定：约 1 秒延迟、系统字体与灰底、不随深浅主题变化、Esc 关不掉、贴边时被裁切，与项目「实心纸面 + 发丝边 + 柔影」的语言不一致。
- 图文创作台侧已有验收过的同名实现（`dsh-plugin/client/tooltip.js` + `tooltip.css`），但 `docs/specs/2026-12-07-connection-samples-tooltips.md` 第 52 行明确写了「不改 DSH 全局或浏览器扩展的提示框」；本次只补这条边界。
- 插件那次「鼠标移开仍显示」的缺陷来自原生 `interest`：没有收到 `loseinterest` 就没有退出（同 spec 第 89 行）。扩展侧没有原生 interest，那条路径不存在，但「移出必消失」仍是本次验收的核心。
- 扩展技术栈无 UI 组件库（React 18 + Tailwind 3.4 + 自有 HSL 令牌），且 `dsh-plugin/client/tooltip.js` 不在该包的 `files` 里（ADR 0040：两个一级包各自独立版本与节奏），不能直接复用。

## 已确认的行为

- 范围：侧栏内所有说明性悬浮提示——图标钮、被截断文本、只读地址、连接状态、同步结果消息。不改组件 prop 形式的页面标题，不改注入网页的框选浮层（closed shadow DOM，按钮用可见文字 + `aria-label`）。
- 外观：`--popover` 纸面、`--border` 的 `.5px` 发丝边、8px 圆角、12px/1.55 正文、柔影（深色加强）、`white-space: pre-wrap` + `overflow-wrap: anywhere`；`max-width` 取 320px 与视口宽减 24px 的较小值，短标签靠 `width: max-content` 自然收窄。
- 交互：悬浮 450ms 出现（不闪），移出 140ms 内消失；键盘聚焦立即出现、移出仍留到失焦；移入提示框本身可继续阅读；Esc 与点击关闭且同一次悬浮不重开；切换触发器不残留上一个的延迟隐藏。
- 定位：优先上方，上方不够翻到下方；水平居中并 clamp 在视口内；面板滚动、窗口缩放、`visualViewport` 变化时重算。
- 无障碍：提示框不是唯一信息来源，触发器保留 `aria-label`；提示文本与无障碍名称不同时补 `aria-describedby`，相同则不重复；不再输出原生 `title`，避免双重提示。
- 覆盖 14 个触发器：10 处由 `title` 改为 `data-tooltip`，4 处原本只有 `aria-label` 的图标钮补上（移除封面、移除标签、删除账号、返回设置）。刷新钮的 `title`「刷新」与 `aria-label`「刷新当前页」不一致，统一为「刷新当前页」。

## 实施与验证约束

- 不新增依赖、不引入 UI 组件库：控制器是纯 TypeScript，加一个 React 挂载组件，样式走现有 `globals.css` 的 `@layer components`。
- 不抽共享包：插件与扩展各持一份控制器（约 200 行）。共享需要新包与构建、发布链改造，而两边的宿主环境不同（插件要 top-layer 绕开宿主堆叠上下文，扩展侧栏是普通页面），ADR 0040 已确立两包独立节奏。可逆的 UI 取舍，按既有惯例不另建 ADR。
- 不挂原生 `interestfor` / `popover`：`position: fixed` 的层在侧栏里已足够，少一条路径少一类 bug。移出消失由 140ms 延迟、`pointerout` 的 `relatedTarget` 判定与窗口 `blur` 立即关闭三重保证。
- 触发源统一写成 `data-tooltip` 属性，控制器用 `MutationObserver` 扫描，React 重渲染不必重新接线。
- 样式必须真的进产物：Tailwind 会按内容扫描裁剪 `@layer components`，类名要在源码里以字面量出现。

## 验收

1. 悬浮任一图标钮或截断文本，450ms 后出现纸面提示；移开鼠标 140ms 内消失，不残留。
2. 键盘 Tab 到同一触发器立即出现；移开鼠标不消失，失焦才消失。
3. Esc 关闭；点击后关闭，同一位置不再弹出。
4. 面板滚动、缩窄、贴底时提示不越界、不被裁切。
5. 深色主题下可读、阴影加强；不出现浏览器原生灰底提示。
6. 定向测试、全量测试、类型检查、构建与 `npm run lint:comments` 通过。

## 实施记录与验证边界

- 2026-12-08 落地：新增 `src/lib/tooltip.ts`（`tooltipPosition` / `createTooltipInteraction` / `tooltipDescriptionIds` / `attachTooltips`）、`src/popup/components/ui/TooltipLayer.tsx`、`globals.css` 的 `.md-tooltip-layer` / `.md-tooltip` 规则；改 6 个文件 14 个触发器。
- 定向 `__tests__/tooltip.test.ts` 12 条通过；扩展包全量 17 文件 101 条通过（本次新增 12 条，此前 89 条）；`typecheck`、`build`、`pnpm lint:comments`（287 → 287，0 新增或改动）通过。
- 构建产物 `dist/assets/popup-BRWLccQn.css` 中确认存在 `.md-tooltip-layer`、`.md-tooltip`、`.md-tooltip[hidden]` 与深色阴影四条规则，未被 Tailwind 裁掉。
- 未做真实浏览器视觉验收：需在 `chrome://extensions` 重新加载 `browser-extension/packages/extension/dist` 后，在侧栏确认浅／深色、贴边、滚动与移出消失。源码检查与单测不冒充这一步。
