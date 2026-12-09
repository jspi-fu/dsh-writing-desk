# 0036 通用网页收录：阅读器按上游原件升级，按收录结果复验

状态：已采纳（2026-12-03）

## 决定与取舍

[NOTICE](../../browser-extension/NOTICE#L51) 单列的 [Mozilla Readability](../../browser-extension/packages/extension/src/lib/reader/Readability.js) 和 [Safari Reader](../../browser-extension/packages/extension/src/lib/reader/reader.js) 保持原件，包括注释。逐条删改虽能减少注释行数，却会让下一次升级难以分辨是上游改变了正文判断，还是我们改了副本。这项决定仅适用于这两个文件，不包括同目录的[提取器调用代码](../../browser-extension/packages/extension/src/lib/reader/index.ts)。来源和分发边界沿用 [ADR 0010](0010-dswritesync-wechatsync-fork.md) 与[上游记录](../../browser-extension/UPSTREAM.md)。

本项目要保住的是**通用网页收录到的标题、正文、摘要和封面**，不是固定某个阅读器获胜。[收录入口](../../browser-extension/packages/extension/src/content/extractor.ts) 有专站和选区路径；通用整页路径才比较 Safari Reader、Defuddle、Readability 的候选。三个候选依次求值，以文本长度、文本与 HTML 长度之比、结构和元数据评分；都没有结果才退到 `<article>`，再不行由调用方尝试常见选择器。只比较候选字数会偏爱长导航或评论；只测最后的赢家又可能掩盖某个阅读器已不能工作。升级时分别看候选，并核对最终收录的 HTML 和 Markdown，不要求上游内部分数恒定。

## 升级时复验什么

| 上游策略及保留理由 | 对照输入与可观察结果 |
| --- | --- |
| [Readability：选正文](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L997)。正文块按长度和逗号为祖先加分，链接密度给候选降权；相近高分候选可上移到共同祖先，再接回相邻的导语和被广告隔开的段落。只取最高分节点容易截断正文；取整页又带入导航。 | 在长导航旁放有导语、两段正文和分享按钮的页面。核对导语和两段的标记文字顺序，不能用导航长度弥补缺段。 |
| [Readability：短文重试](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L1309)。默认 500 字符是重试线，不是最短文章。低于阈值时从缓存恢复页面，依次放宽可疑节点过滤、类名权重、条件清理；各轮均短时取最长的非空结果，全空才返回 `null`。过滤越松，找回正文的机会和带入噪音的机会都会增加。 | 对低于 500 字符的短讯、正文容器名字像评论的短讯及真正空页分别检查；不能只凭字数拒绝前两者，也不能凭空生成正文。 |
| [Readability：结构和媒体](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L647)。连续换行、段落外壳先归一；先标记数据表再条件清理，区分数据与排版。无脚本时还要能看图；恢复懒加载属性并对空 `figure` 补图，仅给识别的嵌入媒体例外，不是原页嵌入一律保留。 | 同页放带表头和题注的数据表、单格排版表、懒加载图片及分享控件。比对数据单元格与图像地址；排版表可解包，但格内正文不能因此丢失。 |
| [Readability：标题与引用](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L385)。优先使用可用的元数据；需从页面标题推断时，要区别站点名、栏目分隔符与标题本身。正文之外单列标题、摘要；无描述时可取首段。图片和链接离开源页面后仍须可定位；有 `<base>` 的页内引用不一定属于当前文档。 | 比对有冒号的标题、带站点后缀的标题、正文中重复标题的 H2，以及有无 description 的两页。再用有 `<base>`、相对图链和页内锚点的页面，看最后结果是否指向原目标，不要求各层保留相同的 URL 字面值。 |
| [Safari Reader：可见布局](../../browser-extension/packages/extension/src/lib/reader/reader.js#L1179)。可用性检查会看站点特例、结构化元数据及可见区域；候选还用文字、几何和字体密度，且对中日韩文字抽样加权。它在有布局的原页面定位，随后[克隆并清理正文、合并额外段落](../../browser-extension/packages/extension/src/lib/reader/reader.js#L1499)。独立解析一串 HTML 不能替代这条路径。 | 在浏览器里分别检查中文长文、含隐藏菜单的文章和只有重复卡片的列表。记录 Safari 能否给出候选、是否漏段或错收导航，再看工作台收到的结果；不要因为另一个候选胜出就认定 Safari 失效。 |

调用方临时处理代码块和 KaTeX；Readability 得到的是文档克隆，因为它会移动或删除节点。用既含代码换行又含公式的页面收录，比较收录结果并检查原页面已还原。Safari 能给出下一页 URL，但当前收录入口不据此抓取或拼接下一页；不把上游此能力当作产品承诺。

## 不迁成产品规则的内容

- 基准 `5ca1cac19b082b4211c7fc65571267ddaa9189f4`。源码例外按原行记：Readability 第 1 行是 ESLint 环境指令，第 2、18 行分别是许可与上游来源；Safari 第 1、2 行是两块独立版权或归属声明。说明性 JSDoc 不是编译指令；它留在这里是因为文件是原件。
- [旧构造函数参数顺序](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L29)、[HTML 可解析但不能逐项重设的属性名](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L626)、[jsdom 将缺失的 `srcset` 表为 `"null"` 的兼容判断](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L1823) 都有明确适用条件，不给工作台另设开关。深度优先遍历、实时集合移走元素后重访索引等不变量留在上游，不作为本项目的 API。
- [遍历性能 TODO](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L1594)、[是否改用 reduce](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L1634)、[清理阶段是否复用原分数](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L1875) 都未指出本项目收录失败。过时的函数说明同样以实现为准，例如 [`parse()`](../../browser-extension/packages/extension/src/lib/reader/Readability.js#L2020) 返回结果对象或 `null` 而不是 `void`。这些不是应登记的使用方缺陷。
