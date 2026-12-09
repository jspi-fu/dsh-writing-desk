# 0020 — 图标体系换成 lucide，手搓 path 退役

状态：已采纳（2026-11-25）

日期：2026-11-25

## 背景

设计文档原来禁止第三方图标库，图标靠 `client/ui.jsx` 里手写的 SVG `PATHS` 注册表（约 30 个 path）。这套 path 是按需求逐个画的，形状质量参差；风格页改版后要表达「科技数码 / 旅行探店 / 干货教程 / 情感故事」等 8 个板块与 15 个预设，靠手搓 path 既不够用也不一致，用户明确要求换成 lucide。

## 决策

- 图标一律来自 `lucide-react`（devDependency，构建时打进 `dist/client.js`，运行时不装依赖）。
- `client/ui.jsx` 的 `Icon` 保留原有名字 API（`plus` / `check` / `trash` / `pen` / `copy` / `link` / `shuffle` …），内部映射到同义 lucide 组件，统一 `strokeWidth 1.7`、`currentColor`、24 viewBox；`ICON_NAMES` 是界面可用的全部名字；`STYLE_ICON_NAMES` 是其中真正适合当风格图标的那批（不含 send/trash/sort 这类动作别名）。风格图标清单由测试核对：预设与板块的 `icon` 必须落在 `STYLE_ICON_NAMES` 里。
- 预设与板块的类型图标由 name 字符串表达：`src/style-presets.js` 的 `icon` 从 emoji 换成 lucide 名（`cpu` / `smartphone` / `plane` / `utensils` / `clapperboard` / `lamp` / `book-open` / `briefcase` / `wrench` / `chart-line` / `sparkles` / `shirt` / `moon` / `baby` / `newspaper`），并新增 `STYLE_CATEGORY_ICONS` 供没有自带图标的风格兜底。`PRESET_VERSION` 提到 2，迁移只把仍是该预设原始 emoji 的图标换成 lucide 名（用户自己挑过的图标保留，口径见下方实现修正），老安装不会停在 emoji。
- 用户风格仍可自带 emoji（历史数据），渲染顺序：emoji（历史数据原样显示）→ 名字在 `STYLE_ICON_NAMES` 里则渲染 lucide → 否则按板块兜底。新选的图标只能从 `STYLE_ICON_NAMES` 里挑，emoji 不再用于新增的界面语义。

**实现修正（2026-11-25）**：`PRESET_VERSION = 2` 迁移只替换**仍是该预设原始 emoji** 的图标行（`src/style-presets.js` 里 `LEGACY_EMOJI` 表逐条比对），用户自己挑过的任何图标（包括换成另一个 emoji）保留不替换——emoji 是历史默认值，不是用户意图的证据。

## 结果

- 省掉维护手搓 path；图标在 12–22px 下几何一致。
- 代价：主包体积增加（lucide 按名引入、tree-shaken 后约几十 KB min）；名字对照表的正确性由 `test/plugin-standards.test.js` 核对。
- `DESIGN.md` 的 Icon 章节与 Don't 条目按本条修订：允许 lucide，不再允许新增手搓 path。