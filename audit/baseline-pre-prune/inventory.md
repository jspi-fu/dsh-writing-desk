# agent-facing 文本盘点

盘点基准：a5d4f20（a5d4f20aa937687457b91b88a0353d0c6093b504）。共 56 条记录（存在 56、已删 0），存在文件合计 423384 字节、估算 93370 tokens；常驻上下文 1293 字节 / 估算 315 tokens；on-demand 422091 字节。

token 口径：CJK 字符按 chars/1.6、其余按 UTF-8 字节/4，四舍五入。常驻口径：只有 AGENTS.md 全文与每个 SKILL.md 的 frontmatter（name+description）注入常驻上下文；其余文件按需读取。

## 逐文件清单（按 bytes 降序，已删文件排末）

| path | class | bytes | tok≈ | 常驻 | findings | disposition | 工作树 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DESIGN.md | reference | 40557 | 8936 | 否 | 1 | keep | unchanged |
| GLOSSARY.md | reference | 36459 | 7809 | 否 | 0 | trim | unchanged |
| README.en.md | human-doc | 16717 | 4176 | 否 | 0 | keep | unchanged |
| README.md | human-doc | 16563 | 3669 | 否 | 0 | keep | unchanged |
| docs/adr/0007-shelf-wall-rework.md | reference | 15618 | 3416 | 否 | 0 | keep | unchanged |
| docs/adr/0032-host-comment-decisions.md | reference | 12464 | 2686 | 否 | 0 | keep | unchanged |
| docs/adr/0013-work-as-first-class.md | reference | 11291 | 2456 | 否 | 0 | keep | unchanged |
| browser-extension/UPSTREAM.md | human-doc | 11168 | 2541 | 否 | 0 | keep | unchanged |
| docs/adr/0006-produce-via-harness-session.md | reference | 10781 | 2371 | 否 | 0 | keep | unchanged |
| docs/adr/0033-adapter-comment-decisions.md | reference | 10393 | 2241 | 否 | 1 | keep | unchanged |
| docs/adr/0010-dswritesync-wechatsync-fork.md | reference | 10338 | 2312 | 否 | 1 | keep | unchanged |
| docs/adr/0009-bridge-extension.md | reference | 10335 | 2304 | 否 | 0 | keep | unchanged |
| docs/adr/0031-client-comment-decisions.md | reference | 10285 | 2202 | 否 | 1 | keep | unchanged |
| docs/adr/0001-writing-desk-architecture-and-harness-migration.md | reference | 10119 | 2242 | 否 | 0 | keep | unchanged |
| docs/adr/0011-take-in-and-capsule-on-any-page.md | reference | 10067 | 2158 | 否 | 0 | keep | unchanged |
| docs/adr/0034-extension-comment-decisions.md | reference | 9651 | 2057 | 否 | 0 | keep | unchanged |
| docs/adr/0015-works-gallery-and-used-sources.md | reference | 9047 | 1942 | 否 | 0 | keep | unchanged |
| docs/adr/0024-work-editor-and-templates.md | reference | 8881 | 1957 | 否 | 2 | keep | unchanged |
| docs/adr/0002-capsule-as-large-folder.md | reference | 8626 | 1830 | 否 | 0 | keep | unchanged |
| docs/adr/0017-extension-scope-capture-and-dispatch.md | reference | 8597 | 1866 | 否 | 0 | keep | unchanged |
| docs/adr/0019-single-skill-package-file-as-truth.md | reference | 8075 | 1801 | 否 | 0 | keep | unchanged |
| docs/adr/0012-bridge-native-messaging.md | reference | 7425 | 1651 | 否 | 0 | keep | unchanged |
| docs/adr/0014-current-and-published-only.md | reference | 7146 | 1558 | 否 | 0 | keep | unchanged |
| docs/adr/0041-extension-connection-liveness.md | reference | 6643 | 1425 | 否 | 0 | keep | unchanged |
| docs/adr/0040-monorepo-two-top-level-packages.md | reference | 6495 | 1479 | 否 | 1 | keep | unchanged |
| docs/adr/0036-reader-decisions.md | reference | 6434 | 1419 | 否 | 6 | keep | unchanged |
| docs/adr/0004-capsule-as-pile.md | reference | 6209 | 1339 | 否 | 0 | keep | unchanged |
| docs/adr/0023-works-page-unpublished-and-archive.md | reference | 5845 | 1268 | 否 | 0 | keep | unchanged |
| PRODUCT.md | reference | 5569 | 1205 | 否 | 0 | keep | unchanged |
| docs/agents/issue-tracker.md | instruction | 5082 | 1271 | 否 | 3 | keep | unchanged |
| docs/adr/0026-preview-as-publish-token-templates.md | reference | 4967 | 1079 | 否 | 0 | keep | unchanged |
| docs/adr/0016-vendored-wechat-formatting.md | reference | 4907 | 1085 | 否 | 4 | keep | unchanged |
| docs/adr/0008-tool-face-criterion.md | reference | 4748 | 1048 | 否 | 0 | keep | unchanged |
| docs/adr/0018-style-page-two-layer-source-files.md | reference | 4697 | 1028 | 否 | 0 | keep | unchanged |
| docs/adr/0029-distill-marks-and-iterating-a-card.md | reference | 4454 | 960 | 否 | 0 | keep | unchanged |
| docs/adr/0039-minimal-first-run-samples.md | reference | 4168 | 916 | 否 | 0 | keep | unchanged |
| docs/adr/0030-pick-or-create-field.md | reference | 4162 | 905 | 否 | 0 | keep | unchanged |
| docs/adr/0021-single-pane-codemirror-and-external-ledger.md | reference | 3924 | 872 | 否 | 0 | keep | unchanged |
| docs/adr/0027-per-ratio-cover-framing.md | reference | 3734 | 807 | 否 | 0 | keep | unchanged |
| docs/adr/0037-capture-fidelity-and-export.md | reference | 3696 | 817 | 否 | 4 | keep | unchanged |
| docs/adr/0022-style-card-click-edits.md | reference | 3540 | 753 | 否 | 0 | keep | unchanged |
| docs/adr/0028-session-handoff-by-gesture-and-quote.md | reference | 3483 | 760 | 否 | 0 | keep | unchanged |
| browser-extension/README.md | human-doc | 3233 | 722 | 否 | 0 | keep | unchanged |
| docs/adr/0005-image-text-focus-cut.md | reference | 3191 | 717 | 否 | 0 | keep | unchanged |
| docs/adr/0025-ux-audit-domain-boundaries.md | reference | 2818 | 599 | 否 | 0 | keep | unchanged |
| docs/adr/0020-lucide-icons.md | reference | 2631 | 590 | 否 | 0 | keep | unchanged |
| .agents/skills/delete-comment/SKILL.md | instruction | 2616 | 563 | 是（frontmatter 249B） | 2 | keep | unchanged |
| docs/adr/0003-remove-scatter-mode.md | reference | 2567 | 557 | 否 | 0 | keep | unchanged |
| docs/adr/0035-build-and-release-boundaries.md | reference | 2418 | 528 | 否 | 0 | keep | unchanged |
| docs/adr/0038-single-license-and-version.md | reference | 2337 | 537 | 否 | 11 | keep | unchanged |
| docs/agents/domain.md | instruction | 2042 | 511 | 否 | 6 | delete | unchanged |
| docs/adr/0031-dispatch-receipt-batch.md | reference | 1830 | 393 | 否 | 2 | keep | unchanged |
| docs/logo-final/LOGO.md | human-doc | 1347 | 302 | 否 | 0 | keep | unchanged |
| docs/agents/triage-labels.md | instruction | 1057 | 264 | 否 | 2 | delete | unchanged |
| AGENTS.md | instruction | 1044 | 261 | 是（全文） | 0 | keep | unchanged |
| dsh-plugin/README.md | human-doc | 893 | 209 | 否 | 0 | keep | unchanged |

## 工作树相对基准的差异

（工作树与基准一致）

## findings 汇总（按 kind 计数）

| kind | baseline | 当前 | 变化 |
| --- | --- | --- | --- |
| historical-reference | — | 19 | — |
| broken-link | — | 13 | — |
| phantom-tool | — | 8 | — |
| duplicate-adr | — | 2 | — |
| missing-path | — | 2 | — |
| dead-command | — | 1 | — |
| identity-table | — | 1 | — |
| missing-identifier | — | 1 | — |

| severity | count |
| --- | --- |
| error | 28 |
| note | 19 |

## 处置汇总

| disposition | files | bytes | targetBytes |
| --- | --- | --- | --- |
| delete | 2 | 3099 | 0 |
| keep | 53 | 383826 | 372627 |
| trim | 1 | 36459 | 32000 |

## findings 明细

| file:line | kind | severity | claim | evidence |
| --- | --- | --- | --- | --- |
| .agents/skills/delete-comment/SKILL.md:12 | broken-link | error | [NOTICE](../../../extension/NOTICE) | 相对链接目标不存在：../../../extension/NOTICE（仓内同名文件：browser-extension/NOTICE） |
| .agents/skills/delete-comment/SKILL.md:13 | dead-command | error | npm run lint:comments | 仓库 packageManager 是 pnpm@11.6.0；scripts 里有 lint:comments，应写 pnpm run lint:comments |
| DESIGN.md:151 | missing-identifier | error | is-inverted | 源码语料中找不到状态修饰类 is-inverted（CSS/TS 均无此选择器） |
| docs/adr/0010-dswritesync-wechatsync-fork.md:14 | historical-reference | note | extension/LICENSE | ADR 历史引用已删或改名的路径：extension/LICENSE（现行位置：LICENSE） |
| docs/adr/0016-vendored-wechat-formatting.md:15 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0016-vendored-wechat-formatting.md:24 | historical-reference | note | vendor/gzh-skill-kit/LICENSE | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit/LICENSE |
| docs/adr/0016-vendored-wechat-formatting.md:43 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0016-vendored-wechat-formatting.md:60 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0024-work-editor-and-templates.md:11 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0024-work-editor-and-templates.md:79 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0031-client-comment-decisions.md:1 | duplicate-adr | error | # 0031 工作台客户端：宿主边界、稿件写入与阅读体验 | 编号 0031 被 docs/adr/0031-client-comment-decisions.md、docs/adr/0031-dispatch-receipt-batch.md 共用 |
| docs/adr/0031-dispatch-receipt-batch.md:1 | duplicate-adr | error | # 0031 用投递批次号确认各平台的结果 | 编号 0031 被 docs/adr/0031-client-comment-decisions.md、docs/adr/0031-dispatch-receipt-batch.md 共用 |
| docs/adr/0031-dispatch-receipt-batch.md:18 | broken-link | error | [UPSTREAM.md](../../extension/UPSTREAM.md) | 相对链接目标不存在：../../extension/UPSTREAM.md（仓内同名文件：browser-extension/UPSTREAM.md） |
| docs/adr/0033-adapter-comment-decisions.md:45 | broken-link | error | [平台注册中心](../../extension/packages/core/src/adapters/registry.ts) | 相对链接目标不存在：../../extension/packages/core/src/adapters/registry.ts（仓内同名文件：browser-extension/packages/core/src/adapters/registry.ts） |
| docs/adr/0036-reader-decisions.md:7 | broken-link | error | [Mozilla Readability](../../extension/packages/extension/src/lib/reader/Readability.js) | 相对链接目标不存在：../../extension/packages/extension/src/lib/reader/Readability.js（仓内同名文件：browser-extension/packages/extension/src/lib/reader/Readability.js） |
| docs/adr/0036-reader-decisions.md:7 | broken-link | error | [NOTICE](../../extension/NOTICE#L51) | 相对链接目标不存在：../../extension/NOTICE（仓内同名文件：browser-extension/NOTICE） |
| docs/adr/0036-reader-decisions.md:7 | broken-link | error | [Safari Reader](../../extension/packages/extension/src/lib/reader/reader.js) | 相对链接目标不存在：../../extension/packages/extension/src/lib/reader/reader.js（仓内同名文件：browser-extension/packages/extension/src/lib/reader/reader.js） |
| docs/adr/0036-reader-decisions.md:7 | broken-link | error | [上游记录](../../extension/UPSTREAM.md) | 相对链接目标不存在：../../extension/UPSTREAM.md（仓内同名文件：browser-extension/UPSTREAM.md） |
| docs/adr/0036-reader-decisions.md:7 | broken-link | error | [提取器调用代码](../../extension/packages/extension/src/lib/reader/index.ts) | 相对链接目标不存在：../../extension/packages/extension/src/lib/reader/index.ts |
| docs/adr/0036-reader-decisions.md:9 | broken-link | error | [收录入口](../../extension/packages/extension/src/content/extractor.ts) | 相对链接目标不存在：../../extension/packages/extension/src/content/extractor.ts（仓内同名文件：browser-extension/packages/extension/src/content/extractor.ts） |
| docs/adr/0037-capture-fidelity-and-export.md:8 | broken-link | error | [turndown.ts](../../extension/packages/core/src/lib/turndown.ts) | 相对链接目标不存在：../../extension/packages/core/src/lib/turndown.ts（仓内同名文件：browser-extension/packages/core/src/lib/turndown.ts） |
| docs/adr/0037-capture-fidelity-and-export.md:9 | broken-link | error | [buildClipboardMarkdown](../../extension/packages/extension/src/popup/stores/stash.ts) | 相对链接目标不存在：../../extension/packages/extension/src/popup/stores/stash.ts（仓内同名文件：browser-extension/packages/extension/src/popup/stores/stash.ts） |
| docs/adr/0037-capture-fidelity-and-export.md:10 | broken-link | error | [ZipDownloadAdapter](../../extension/packages/core/src/adapters/platforms/zip-download.ts) | 相对链接目标不存在：../../extension/packages/core/src/adapters/platforms/zip-download.ts（仓内同名文件：browser-extension/packages/core/src/adapters/platforms/zip-download.ts） |
| docs/adr/0037-capture-fidelity-and-export.md:11 | broken-link | error | [adapters/index.ts](../../extension/packages/extension/src/adapters/index.ts) | 相对链接目标不存在：../../extension/packages/extension/src/adapters/index.ts |
| docs/adr/0038-single-license-and-version.md:5 | historical-reference | note | extension/LICENSE | ADR 历史引用已删或改名的路径：extension/LICENSE（现行位置：LICENSE） |
| docs/adr/0038-single-license-and-version.md:5 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0038-single-license-and-version.md:5 | historical-reference | note | extension/README.md | ADR 历史引用已删或改名的路径：extension/README.md（现行位置：README.md） |
| docs/adr/0038-single-license-and-version.md:5 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0038-single-license-and-version.md:7 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/packages/core/package.json | ADR 历史引用已删或改名的路径：extension/packages/core/package.json（现行位置：browser-extension/packages/core/package.json） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/packages/core/src/index.ts | ADR 历史引用已删或改名的路径：extension/packages/core/src/index.ts（现行位置：browser-extension/packages/core/src/index.ts） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/packages/extension/manifest.json | ADR 历史引用已删或改名的路径：extension/packages/extension/manifest.json（现行位置：browser-extension/packages/extension/manifest.json） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/packages/extension/package.json | ADR 历史引用已删或改名的路径：extension/packages/extension/package.json（现行位置：browser-extension/packages/extension/package.json） |
| docs/adr/0038-single-license-and-version.md:10 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0040-monorepo-two-top-level-packages.md:18 | historical-reference | note | extension/pnpm-workspace.yaml | ADR 历史引用已删或改名的路径：extension/pnpm-workspace.yaml（现行位置：pnpm-workspace.yaml） |
| docs/agents/domain.md:8 | missing-path | error | GLOSSARY-MAP.md | 反引号路径在仓库中不存在：GLOSSARY-MAP.md |
| docs/agents/domain.md:11 | phantom-tool | error | /domain-modeling | 仓库没有 /domain-modeling：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/domain.md:11 | phantom-tool | error | /grill-with-docs | 仓库没有 /grill-with-docs：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/domain.md:11 | phantom-tool | error | /improve-codebase-architecture | 仓库没有 /improve-codebase-architecture：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/domain.md:26 | missing-path | error | GLOSSARY-MAP.md | 反引号路径在仓库中不存在：GLOSSARY-MAP.md |
| docs/agents/domain.md:45 | phantom-tool | error | /domain-modeling | 仓库没有 /domain-modeling：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/issue-tracker.md:19 | phantom-tool | error | mattpocock/skills | 外部仓库或命令引用：mattpocock/skills，本仓无此目录、.agents/skills/ 与源码中也无定义 |
| docs/agents/issue-tracker.md:23 | phantom-tool | error | /triage | 仓库没有 /triage：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/issue-tracker.md:43 | phantom-tool | error | /wayfinder | 仓库没有 /wayfinder：.agents/skills/ 下无此技能目录，源码里也无对应 skill 名 |
| docs/agents/triage-labels.md:5 | identity-table | error | Label in mattpocock/skills ↔ Label in our tracker | 表头「Label in mattpocock/skills」与「Label in our tracker」的 5 行取值逐行相同（`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`），是恒等式映射表 |
| docs/agents/triage-labels.md:5 | phantom-tool | error | mattpocock/skills | mattpocock/skills 是外部仓库引用，本仓没有该目录或子模块 |
