<h1 align="center">图文创作台</h1>

<p align="center"><b>DeepSeek Harness 的图文创作工作台：一句话记灵感，拖进创作会话写成图文，在书桌上改稿、排期，投递到平台草稿箱。</b></p>

<p align="center">
  <a href="#安装">安装</a> ·
  <a href="#它是什么">它是什么</a> ·
  <a href="#创作会话">创作会话</a> ·
  <a href="#四个页面">四个页面</a> ·
  <a href="#浏览器扩展">浏览器扩展</a> ·
  <a href="#开发">开发</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <img alt="DeepSeek Harness 0.4.x" src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.x-111?style=flat-square">
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/GPL--3.0-%E5%BC%80%E6%BA%90-111?style=flat-square"></a>
  <a href="https://github.com/jspi-fu/dsh-writing-desk/stargazers"><img alt="Star" src="https://img.shields.io/github/stars/jspi-fu/dsh-writing-desk?style=flat-square&color=111&label=Star"></a>
</p>

<br>

## 它是什么

装在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 右侧栏里的一个页面。打开是一面灵感墙：一句话记一张卡，同一线索的几张卡收进胶囊；把卡或胶囊拖进旁边的对话，创作会话就按你的风格写成图文。写回来的稿子进作品编辑器，边写边渲染，切到预览看发出去的样子，自动保存；排上日历，再复制正文或存成文件夹去发布。

四个页面：**灵感 · 内容 · 排期 · 风格**。界面有中文和英文，默认跟随 DeepSeek Harness 的语言，也可以在插件设置里固定；切到英文后，正文和标题也用英文写。网页版在手机浏览器里也能打开。

以**小红书、公众号、知乎**为主，其他图文平台通用。

写稿发生在 DSH 创作会话里：生成用你在 DeepSeek Harness 里配好的模型，写作规则与图文写作法以 Skill 的形式实时供给会话。工作台自己不做任何模型调用，只管数据、看板和人工介入。

<br>

## 安装

要求 DeepSeek Harness `>=0.4.0-alpha.1 <0.5.0-0`。插件只依赖 DSH 官方包，不需要安装其他社区插件。

插件目前**尚未发布到 npm 和插件市场**：`@jspi-fu/dsh-writing-desk` 在 registry 上还不存在，`index.json` 里登记的 `0.7.0` 也指向这个未发布的包。现在只能从仓库源码安装。

在仓库根目录：

```bash
pnpm install && pnpm build

dsh plugin --profile desktop add link:/仓库绝对路径/dsh-writing-desk/dsh-plugin
```

网页版把 `desktop` 换成 `web`。桌面版安装前先完全退出，安装后按结果的提示重载或重启。终端里没有 `dsh` 时，先在桌面版菜单里选择「管理 dsh 命令」。

第一次打开是极简示例：墙上笔记、文件、链接各一张，加一张两成员的胶囊；文件卡排在安装次日 20:00，另有三件示例作品与 6 张初始文风。设置底部可以「清空示例数据」。

卸载时把 `add` 换成 `remove @jspi-fu/dsh-writing-desk`。你的内容一直在 `~/.dsh/writing-desk/`，不会跟着删。

发布之后，`dsh plugin --profile desktop add @jspi-fu/dsh-writing-desk` 与插件市场索引（`index.json`）才会可用；工作台也会每小时最多查一次 npm 上的版本号，有新版本时在顶栏提示。

<br>

## 创作会话

**拖进去，就开工。** 把灵感卡或胶囊拖到对话输入框下方的接驳条，素材引用就填进输入框——补一句「写成小红书笔记，口语一点」，回车。不拖也行：点卡片黑胶囊「成稿」直接开一个创作会话，素材以同款引用签落在输入框；或用小箭头菜单「添加到当前会话」「复制给 AI」。

**按任务推进。** 会话结合你的请求与稿件已有的意图、正文和审读结果，选择意图、成稿、审读、润色、平台改写、视觉或提炼技能。缺关键判断或材料才问，不在每个阶段停一次；单独说「检查」只出报告，说「写完／优化」则可以自行修正复审。配图需你明确要求，发布和长期规则生效仍由你决定。

**一件作品，多份稿。** 通用稿可以同稿多发，也能在同一作品内保留公众号、知乎、小红书等平台定制稿，自建站按具体站点区分。各稿的标题、正文、封面、配图和审读独立保存；改通用稿只提醒平台稿可能需要更新，不覆盖你已经改过的内容。旧版本写回会被挡下，不静默覆盖人工修改。

**同一编辑器切稿。** 内容页点开作品，切换通用稿或平台稿，一次编辑一份。切换前先保存；封面、审读、预览和继续创作一起跟随当前稿。公众号沿用模板阅读预览，其他平台使用中性正文预览，不仿真各平台后台外观。

**发布前看清取稿。** 勾选目标后，有平台稿默认用平台稿，没有则用通用稿，也能改选通用稿。各目标独立记成败、重试和最近成功发布稿，一个平台成功不会覆盖另一个平台的内容；不增加发布历史版本库。

**规则会自己长。** 会话从你的改稿方向里看出偏好，提炼成规则提案；你在风格页点「启用」，之后每篇都遵守。

<br>

## 四个页面

### 灵感

一句话，一个灵感。文字、链接、图片、视频、文件贴进来就是一张卡片：16:9 封面、两行标题、站点行，整卡点开就是编辑。笔记、链接、文件三个页签共用一个导入弹层；链接会自动读标题、简介和封面，文件个数不限，单个上限 250MB。

先找得到，再动手。顶部搜索加排序（最近添加 / 最早添加 / 按标题），底部直接切分类（全部 / 笔记 / 文件 / 链接）；标签收进 dockbar 上方的小列，单选过滤，还能改名或删掉标签本身。

同一条线索，收进一个胶囊。勾几张小卡就能合成胶囊：墙上是 2×2 成员封面加张数，可以多选、解散、继续加成员，但没有编辑入口——它只是灵感的集合。整墙支持勾选、框选，也能多选后一起「添加到当前会话」「进入创作」。

旧数据一键搬过来。设置里有「从自媒体工作台迁移」：预览条数后一键导入灵感、排期和媒体文件，按名字合并角度与读者，不满意可以撤销。

### 内容

只有「未发布 / 归档」：未发布是工作清单，归档是作品集；平台稿不拆成多件作品。

编辑器边写边渲染，可以在「编辑 / 预览」之间切换，预览分手机与桌面两种宽度；有排版模板与按比例裁切的封面；改动自动保存，保存状态和版本冲突都在稿面顶栏显示。

同一作品在这里切通用稿或平台稿，一次编辑一份；封面、审读报告、预览和继续创作一起跟随当前稿。

发布前勾选目标，页面会显示每个目标实际取哪份稿；投递结果、重试和最近成功副本都按目标独立记录。

### 排期

一张日历，两件事。每天一张灵感邮票，日历左上角记着你的连续记录；灵感或整张胶囊从右边拖到某一天，就到点提醒你处理。已排期的拖回待排期托盘即撤排期。右上角永远是下一条排期。

### 风格

按哪个平台写，你定。深度叙事、理性论证、技术教程、资讯快稿、社区人格、图片笔记，6 张初始文风覆盖 21 个平台；每张卡绑定哪些平台可以自己改，也可以绑定自建站并给它上传图标。没有「新建文风」按钮，文风只从材料提炼或在现有文风上迭代。

也可以是你自己的。贴几篇你写过的稿子（或它们链接），创作会话提炼成专属风格卡，随时改。

也可以直接从作品学。在风格页选 1–6 件作品，工作台读取相关创作对话、各目标成功发布稿与当前改动，没有发布稿才用当前稿；同一作品的多个平台版本只算一个样本。提炼只产出候选规则与风格改动，你接受后才生效；缺少对话材料会明确说明。

风格的正文与写作规则本身就是一份 Markdown：风格页可以逐条确认会话的提案，也可以直接改源文件（存在 `~/.dsh/skills/writing-desk-voice/`，规则在 `SKILL.md`，风格卡在 `styles/<id>.md`），改完创作会话立刻读到。

<br>

## 浏览器扩展

装上 [DSH创作助手](browser-extension/) 浏览器扩展，就能把网页收录进灵感墙，并把工作台下发的成稿投递到平台草稿箱。

扩展与工作台经 Native Messaging 自动配对：插件在 DSH 启动时注册本地助手，零 token、零粘贴、零端口。作品编辑器一键把成稿投递到 21 个平台的草稿箱：公众号、知乎、掘金、微博、B 站、豆瓣、百家号、搜狐号、CSDN、思否、语雀、雪球、人人都是产品经理、51CTO、慕课手记、开源中国、博客园、东方财富、阿里云开发者社区、少数派、小红书；自建站支持 WordPress、Typecho 与 MetaWeblog。多数平台用你自己的登录态走官方 Web 接口，小红书走页面自动化，正文与图片由扩展转存。各平台没有统一的正式发布接口，草稿到你确认后才算发布；小红书只保存到浏览器本地草稿箱，扩展不会点发布。

扩展侧栏有「收录」（整页或选区一键收进灵感墙；DSH 没开着也照收，启动后自动出现在灵感墙）、「投递」与「账号」三栏，共用同一个设置页。收录与投递执行是扩展的全部职责，它不单独提供「同步当前网页」。

没有浏览器扩展时，照旧复制正文或保存文件夹：默认在 `~/Documents/图文创作台/`，里面有图文正文、封面首图和配图。

<br>

## 要花钱吗

插件本身免费开源，不带任何密钥。用到模型的地方，走你在 DeepSeek Harness 里配好的账号。

| | 用什么 | 说明 |
| --- | --- | --- |
| **写正文** | DeepSeek Harness 里你已经配好的模型 | 在创作会话里完成，按你自己的账户计费 |
| **画封面首图、配图** | DSH 里可用的生图工具（如订阅生图） | 明确要求配图才调用；没有生图工具时封面退化为纯文字版，正文不受影响 |

<br>

## 问答

<details>
<summary><b>我的东西存在哪？</b></summary>
<br>

全在本机 `~/.dsh/writing-desk/`，桌面版和网页版共用。风格与写作规则在 `~/.dsh/skills/writing-desk-voice/`。没有云端，没有账号系统。

</details>

<details>
<summary><b>没有生图模型也能用吗？</b></summary>
<br>

能。正文和标题照常，封面用封面大字合成一张纯文字版。会话侧接上生图工具后，封面首图和配图都会画出来。

</details>

<details>
<summary><b>工作台里有对话助手吗？</b></summary>
<br>

工作台本身没有。成稿在 DeepSeek Harness 的创作会话里进行——那是 DSH 自己的会话，不是工作台内置的助手。工作台把素材、规则、产物在会话和工作台之间搬来搬去，写作由 DSH 配好的模型完成。

</details>

<details>
<summary><b>能直接发布吗？</b></summary>
<br>

能发到草稿箱，前提是装上浏览器扩展。平台没有统一的正式发布接口，草稿到你确认后才算发布；具体覆盖的平台与投递方式见[浏览器扩展](#浏览器扩展)。

</details>

<details>
<summary><b>这是 DeepSeek 做的吗？</b></summary>
<br>

不是，是社区插件。正文由你在 DeepSeek Harness 里配置的模型生成，按你自己的账户计费。

</details>

<br>

## 开发

日常迭代在桌面版里做：先完全退出桌面版，用 `dsh plugin --profile desktop add link:/仓库绝对路径/dsh-writing-desk/dsh-plugin` 把本包以 `link:` 装进桌面 profile，再启动。改 `client/` 后跑 `pnpm build` 重新打包 `dist/client.js`；改 `src/` 要重启 DeepSeek Harness。

```bash
pnpm install && pnpm test      # 全仓安装与确定性测试
pnpm verify                    # 测试 + 类型检查 + 当前工作树政策检查
pnpm build                     # 打包 dsh-plugin/client/ → dist/client.js
pnpm watch                     # 监听 client/ 并重新打包
pnpm --filter @jspi-fu/dsh-writing-desk test:gui   # Playwright 驱动真实网页版做 GUI 冒烟
pnpm --filter @jspi-fu/dsh-writing-desk test:gui:ego   # 同一组用例改跑 ego-browser
pnpm index                     # 发布后更新 index.json 的版本和发布时间
pnpm build:extension           # 构建 DSH创作助手 扩展
pnpm verify:install            # 在仓内一次性 DSH_HOME 里验安装与网页版
cd dsh-plugin && npm pack      # 打出可安装的 tgz
```

`pnpm test` 只跑不依赖 Git 状态的仓库测试与所有子包测试；`pnpm verify` 再串类型检查、注释检查和文档检查，作为提交前的本地总检。`test:gui` 与 `test:gui:ego` 的流程、就绪检查和失败分类见 [ADR 0043](docs/adr/0043-gui-smoke-tests.md)；前者要起一个临时 DSH 实例（约 30 秒），缺 `dsh` 命令或浏览器时整组跳过。测试与提交的完整边界见 [ADR 0056](docs/adr/0056-test-and-commit-boundaries.md)。

`pnpm verify:install` 验的是用户真实走的安装路径：它在 `.dsh-verify/` 这个干净 `DSH_HOME` 里用 `file:` 装本包并起网页版。首次 `pnpm install` 会运行根包的 `prepare`，尝试把 `core.hooksPath` 指到 `.githooks/`；已有其他 hooksPath 时不会覆盖，并明确告警不会自动运行。`pre-commit` 只检查暂存快照中的注释与文档，不跑测试，也可被 `--no-verify` 跳过；完整本地检查用 `pnpm verify`。不需要钩子时 `git config --unset core.hooksPath`。

`index.json` 是插件索引，`pnpm index` 会按 npm 上的最新发布刷新里面的版本号和发布时间；这个包发布之前，它只保留发布时写下的旧条目。

| 目录 | 内容 |
| --- | --- |
| `dsh-plugin/` | DSH 插件 npm 包（包根即此目录）：`src/` Host 接口、状态机、harness 工具与 skill、本地存储、桥接投递箱；`client/` 界面；`skills/` 八个任务 skill 与共享上下文；`native/` 本地助手与 NM 注册器；`dist/` 打包产物；`assets/` 示例素材；`locale/` 多语言 |
| `browser-extension/` | DSH创作助手浏览器扩展与本地助手：网页收录、成稿投递到平台草稿箱（`browser-extension/packages/`） |
| `scripts/` | 注释审计、agent-facing 文档检查、插件索引与发版验收（仓库级） |
| `docs/` | ADR、视觉规范、站点包规格与 logo 存档；根目录另有 `GLOSSARY.md`、`PRODUCT.md`、`DESIGN.md` |

结构决策见 [ADR 0040](docs/adr/0040-monorepo-two-top-level-packages.md)。扩展不进 npm 插件包；在 `dsh-plugin/` 下 `npm pack` 的产物是插件本体加 `native/` 本地助手。扩展接入面（Native Messaging 自动配对）见 [ADR 0012](docs/adr/0012-bridge-native-messaging.md)。两个包各自独立发版，统一按 GPL-3.0 发布。

**安全：** 每个接口都经过 Host 鉴权；模型输出和读到的外部内容只取固定字段、限制长度，操作走白名单；粘贴的链接不能访问本机和内网。漏洞请走 [Security Advisories](https://github.com/jspi-fu/dsh-writing-desk/security/advisories/new) 私下报告。

<br>

## 致谢

本项目开发过程中参考了如下开源项目，感谢他们的贡献：

- [Wechatsync](https://github.com/wechatsync/Wechatsync)
- [MultiPost-Extension](https://github.com/leaperone/MultiPost-Extension)

<p align="center"><sub>Copyright (c) 2026 aeson(烨笙总Yes) · <a href="LICENSE">GPL-3.0</a></sub></p>
