# 0046 对话框投到工作台根元素：用 portal 收掉 fixed 补丁

状态：已采纳（2026-12-12）。本条修订 [0044](0044-dialog-tiers-and-confirm-ownership.md) 的「不做 portal」条目——0044 立住了语义层级，但把「容器内浮层被层叠上下文困住」记成了遗留。遗留现在收掉。

## 背景

0044 解决了「同层靠文档顺序仲裁」的问题。剩下那一族是**包含块**问题：

- 风格页与排期页把对话框渲染在 `.md-board-page` **内部**。该容器是 `container-type: size`，由此既是层叠上下文、又成为绝对定位后代的包含块，并且自己带 `overflow: hidden auto`。
- 于是遮罩与浮层被困在板页的层叠上下文里：**顶部栏（`z-index: 30`）画在遮罩之上**——浮层打开时导航与齿轮仍可点，模态性失效；浮层高于容器时还会被 `overflow` 裁掉底部。
- 历史上有三处 `:has()` + `position: fixed` 补丁在绕它（`.md-dialog-mask:has(> .md-tip-note)`、`.md-works-page > .md-dialog-mask`、`style-editor.css` 里 `:has(.md-source-dialog)/.md-distill`）。它们只把**位置**挪对了，层级仍然被困——这正是 0044 提到的「靠 fixed 补丁只解了滚动裁切」。

真浏览器回路证实：`gui/overlay-portal.gui.mjs` 在风格页滚动后打开风格卡浮层，断言「浮层完整在面板视口内 / 中心命中自己 / 遮罩覆盖到面板顶端」。修复前第三条红，截图里顶部栏亮在遮罩之上。

## 决策

| 事项 | 决策 |
| --- | --- |
| 渲染位置 | `Dialog` 的遮罩与脏值确认框一律 `createPortal` 到工作台根元素 `.md-root` |
| 目标来源 | `PortalScope` context 携带根元素 ref（与 `TooltipLayer` 同一套作用域口径）；取不到目标时按原样内联渲染 |
| 调用点 | 一个都不改。style / schedule / content / work-editor / capsule 里所有 `<Dialog>` 保持源码形状 |
| 旧补丁 | 三处 `position: fixed` 补丁全部删除，遮罩回落到 `.md-dialog-mask` 的基础几何（`absolute; inset: 0` = 面板盒） |
| 观感 | 风格编辑浮层的「顶部对齐 + 毛玻璃 + 内部滚动」保留，只把几何从视口（`100vw`/`100vh`）换回面板相对 |

## 为什么不走 top layer

现代做法是把对话框放进 top layer（`<dialog>` 的 `showModal()` 或 `popover`），它天然无视任何层叠上下文与祖先裁切。**但它定位的基准是视口**：本产品的对话框必须限定在侧栏面板内（DESIGN.md 的浮层规范），而面板只是 DSH 窗口里的一块。放进 top layer，遮罩会盖住整个宿主窗口，包括会话区与左栏——那是产品语义错误，不是风格差异。

所以取 portal 到 `.md-root`：既脱离页面容器的层叠上下文与裁切，又保留「浮层只属于这块面板」的边界。代价是必须有一个挂载点约定（`PortalScope`），换来的是 `z-index` 语义（70/80）继续有效、`useEscapeLayer` 与事件冒泡不动。

## 影响面

- 脏值确认（`ConfirmDiscard`）是 `Dialog` 里与遮罩**并列的兄弟节点**，只投遮罩会把它留在页面容器里被主遮罩压死——两个节点必须同投。这一条是实施时才发现的，0044 的层级规则本身没错，错的是「都在同一棵树里」这个前提在页面容器内不成立。
- 作品页、排期页、胶囊浮层、作品编辑器里的浮层全部随之归位，无需逐个改。

## 验证边界

- `gui/overlay-portal.gui.mjs` 旧红新绿；`gui/settings-overlay.gui.mjs` 保持绿（确认层 80 未被破坏）。
- 截图证据三处：排期页宜事签（竖排纸条完整、居中偏差 dx=1/dy=0）、作品页删除确认、风格编辑里的脏值确认层（两张遮罩同为 `.md-root` 直接子元素，主浮层 70 / 确认层 80）。
- 客户端构建 `dist/client.js` 963.4 KB（`react-dom` 是 7.3 KB 薄入口，`createPortal` 只拼一个 portal 元素；打包 external 未变，未引入第二份渲染器）。
- 未逐一截图：排期页「某天的排期」浮层、胶囊页内浮层、作品页的封面/模板/来源浮层。它们走同一个 `Dialog`、同一个挂载点，机制相同；属于同机制推定而非实测。