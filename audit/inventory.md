# agent-facing 文本盘点

盘点基准：工作树。共 54 条记录（存在 52、已删 2），存在文件合计 409933 字节、估算 90094 tokens；常驻上下文 122 字节 / 估算 31 tokens；on-demand 409811 字节。

token 口径：CJK 字符按 chars/1.6、其余按 UTF-8 字节/4，四舍五入。常驻口径：只有 AGENTS.md 全文与每个 SKILL.md 的 frontmatter（name+description）注入常驻上下文；其余文件按需读取。

## 剪枝前后对比

| 指标 | baseline（HEAD ba4fad6） | 当前 | 变化 |
| --- | --- | --- | --- |
| files | 54 | 52 | -2 |
| bytes | 412918 | 409933 | -2985 |
| tokens≈ | 90751 | 90094 | -657 |
| 常驻 bytes | 684 | 122 | -562 |
| 常驻 tokens≈ | 163 | 31 | -132 |
| on-demand bytes | 412234 | 409811 | -2423 |
| findings | 19 | 19 | 0 |

注：baseline 字节取自 git blob（LF）；剪枝前工作树因部分文件 CRLF 检出略大，实测总 bytes 424258 / tokens≈93586 / 常驻 1293B；AGENTS、SKILL、DESIGN 与 blob 一致，issue-tracker（5132B）与 GLOSSARY（36771B）为 CRLF 检出值。findings 实测 59（lead 估算 60，差异来自历史引用归入 note 类与按行去重）

常驻上下文按文件对比：

| path | baseline bytes | 当前 bytes | baseline tok≈ | 当前 tok≈ |
| --- | --- | --- | --- | --- |
| .agents/skills/delete-comment/SKILL.md | 249 | — | 54 | — |
| AGENTS.md | 435 | 122 | 109 | 31 |
| 合计 | 684 | 122 | 163 | 31 |

## 逐文件清单（按 bytes 降序，已删文件排末）

| path | class | bytes | tok≈ | 常驻 | findings | disposition | 工作树 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DESIGN.md | reference | 37762 | 8237 | 否 | 0 | keep | unchanged |
| GLOSSARY.md | reference | 36771 | 7887 | 否 | 0 | trim | unchanged |
| README.en.md | human-doc | 16717 | 4176 | 否 | 0 | keep | unchanged |
| README.md | human-doc | 16563 | 3669 | 否 | 0 | keep | unchanged |
| docs/adr/0007-shelf-wall-rework.md | reference | 15722 | 3442 | 否 | 0 | keep | unchanged |
| docs/adr/0032-host-comment-decisions.md | reference | 12464 | 2686 | 否 | 0 | keep | unchanged |
| docs/adr/0013-work-as-first-class.md | reference | 11291 | 2456 | 否 | 0 | keep | unchanged |
| browser-extension/UPSTREAM.md | human-doc | 11168 | 2541 | 否 | 0 | keep | unchanged |
| docs/adr/0006-produce-via-harness-session.md | reference | 10781 | 2371 | 否 | 0 | keep | unchanged |
| docs/adr/0010-dswritesync-wechatsync-fork.md | reference | 10419 | 2332 | 否 | 1 | keep | unchanged |
| docs/adr/0033-adapter-comment-decisions.md | reference | 10401 | 2243 | 否 | 0 | keep | unchanged |
| docs/adr/0009-bridge-extension.md | reference | 10335 | 2304 | 否 | 0 | keep | unchanged |
| docs/adr/0031-client-comment-decisions.md | reference | 10285 | 2202 | 否 | 0 | keep | unchanged |
| docs/adr/0001-writing-desk-architecture-and-harness-migration.md | reference | 10228 | 2269 | 否 | 0 | keep | unchanged |
| docs/adr/0011-take-in-and-capsule-on-any-page.md | reference | 10067 | 2158 | 否 | 0 | keep | unchanged |
| docs/adr/0034-extension-comment-decisions.md | reference | 9651 | 2057 | 否 | 0 | keep | unchanged |
| docs/adr/0015-works-gallery-and-used-sources.md | reference | 9047 | 1942 | 否 | 0 | keep | unchanged |
| docs/adr/0024-work-editor-and-templates.md | reference | 8881 | 1957 | 否 | 2 | keep | unchanged |
| docs/adr/0002-capsule-as-large-folder.md | reference | 8626 | 1830 | 否 | 0 | keep | unchanged |
| docs/adr/0017-extension-scope-capture-and-dispatch.md | reference | 8597 | 1866 | 否 | 0 | keep | unchanged |
| docs/adr/0019-single-skill-package-file-as-truth.md | reference | 8075 | 1801 | 否 | 0 | keep | unchanged |
| docs/adr/0012-bridge-native-messaging.md | reference | 7425 | 1651 | 否 | 0 | keep | unchanged |
| docs/adr/0014-current-and-published-only.md | reference | 7146 | 1558 | 否 | 0 | keep | unchanged |
| docs/adr/0041-extension-connection-liveness.md | reference | 6679 | 1433 | 否 | 0 | keep | unchanged |
| docs/adr/0036-reader-decisions.md | reference | 6586 | 1457 | 否 | 0 | keep | unchanged |
| docs/adr/0040-monorepo-two-top-level-packages.md | reference | 6495 | 1479 | 否 | 1 | keep | unchanged |
| docs/adr/0004-capsule-as-pile.md | reference | 6209 | 1339 | 否 | 0 | keep | unchanged |
| docs/adr/0023-works-page-unpublished-and-archive.md | reference | 5845 | 1268 | 否 | 0 | keep | unchanged |
| PRODUCT.md | reference | 5569 | 1205 | 否 | 0 | keep | unchanged |
| docs/adr/0026-preview-as-publish-token-templates.md | reference | 5010 | 1090 | 否 | 0 | keep | unchanged |
| docs/adr/0016-vendored-wechat-formatting.md | reference | 4907 | 1085 | 否 | 4 | keep | unchanged |
| docs/adr/0008-tool-face-criterion.md | reference | 4748 | 1048 | 否 | 0 | keep | unchanged |
| docs/adr/0018-style-page-two-layer-source-files.md | reference | 4697 | 1028 | 否 | 0 | keep | unchanged |
| docs/adr/0029-distill-marks-and-iterating-a-card.md | reference | 4454 | 960 | 否 | 0 | keep | unchanged |
| docs/adr/0039-minimal-first-run-samples.md | reference | 4168 | 916 | 否 | 0 | keep | unchanged |
| docs/adr/0030-pick-or-create-field.md | reference | 4162 | 905 | 否 | 0 | keep | unchanged |
| docs/adr/0021-single-pane-codemirror-and-external-ledger.md | reference | 3924 | 872 | 否 | 0 | keep | unchanged |
| docs/adr/0027-per-ratio-cover-framing.md | reference | 3734 | 807 | 否 | 0 | keep | unchanged |
| docs/adr/0037-capture-fidelity-and-export.md | reference | 3728 | 825 | 否 | 0 | keep | unchanged |
| docs/adr/0022-style-card-click-edits.md | reference | 3540 | 753 | 否 | 0 | keep | unchanged |
| docs/adr/0028-session-handoff-by-gesture-and-quote.md | reference | 3483 | 760 | 否 | 0 | keep | unchanged |
| browser-extension/README.md | human-doc | 3233 | 722 | 否 | 0 | keep | unchanged |
| docs/adr/0005-image-text-focus-cut.md | reference | 3228 | 726 | 否 | 0 | keep | unchanged |
| docs/adr/0025-ux-audit-domain-boundaries.md | reference | 2829 | 602 | 否 | 0 | keep | unchanged |
| docs/adr/0020-lucide-icons.md | reference | 2667 | 598 | 否 | 0 | keep | unchanged |
| docs/adr/0003-remove-scatter-mode.md | reference | 2602 | 565 | 否 | 0 | keep | unchanged |
| docs/adr/0035-build-and-release-boundaries.md | reference | 2429 | 530 | 否 | 0 | keep | unchanged |
| docs/adr/0038-single-license-and-version.md | reference | 2348 | 540 | 否 | 11 | keep | unchanged |
| docs/adr/0042-dispatch-receipt-batch.md | reference | 1838 | 395 | 否 | 0 | keep | unchanged |
| docs/logo-final/LOGO.md | human-doc | 1347 | 302 | 否 | 0 | keep | unchanged |
| dsh-plugin/README.md | human-doc | 930 | 218 | 否 | 0 | keep | unchanged |
| AGENTS.md | instruction | 122 | 31 | 是（全文） | 0 | keep | modified（基准 435B） |
| .agents/skills/delete-comment/SKILL.md | instruction | 2621 | 565 | 是（frontmatter 249B） | 0 | delete | deleted（基准 2621B） |
| docs/agents/issue-tracker.md | instruction | 809 | 202 | 否 | 0 | delete | deleted（基准 809B） |

## 工作树相对基准的差异

| state | files | paths |
| --- | --- | --- |
| modified | 1 | AGENTS.md |
| deleted | 2 | .agents/skills/delete-comment/SKILL.md<br>docs/agents/issue-tracker.md |

## findings 汇总（按 kind 计数）

| kind | baseline | 当前 | 变化 |
| --- | --- | --- | --- |
| historical-reference | 19 | 19 | 0 |

| severity | count |
| --- | --- |
| error | 0 |
| note | 19 |

## 处置汇总

| disposition | files | bytes | targetBytes |
| --- | --- | --- | --- |
| delete | 2 | 3430 | 0 |
| keep | 51 | 373162 | 369778 |
| trim | 1 | 36771 | 32000 |

## findings 明细

| file:line | kind | severity | claim | evidence |
| --- | --- | --- | --- | --- |
| docs/adr/0010-dswritesync-wechatsync-fork.md:14 | historical-reference | note | extension/LICENSE | ADR 历史引用已删或改名的路径：extension/LICENSE（现行位置：LICENSE） |
| docs/adr/0016-vendored-wechat-formatting.md:15 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0016-vendored-wechat-formatting.md:24 | historical-reference | note | vendor/gzh-skill-kit/LICENSE | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit/LICENSE |
| docs/adr/0016-vendored-wechat-formatting.md:43 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0016-vendored-wechat-formatting.md:60 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0024-work-editor-and-templates.md:11 | historical-reference | note | vendor/gzh-skill-kit | ADR 历史引用已删或改名的路径：vendor/gzh-skill-kit |
| docs/adr/0024-work-editor-and-templates.md:79 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0038-single-license-and-version.md:7 | historical-reference | note | extension/LICENSE | ADR 历史引用已删或改名的路径：extension/LICENSE（现行位置：LICENSE） |
| docs/adr/0038-single-license-and-version.md:7 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0038-single-license-and-version.md:7 | historical-reference | note | extension/README.md | ADR 历史引用已删或改名的路径：extension/README.md（现行位置：README.md） |
| docs/adr/0038-single-license-and-version.md:7 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0038-single-license-and-version.md:9 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0038-single-license-and-version.md:11 | historical-reference | note | extension/UPSTREAM.md | ADR 历史引用已删或改名的路径：extension/UPSTREAM.md（现行位置：browser-extension/UPSTREAM.md） |
| docs/adr/0038-single-license-and-version.md:11 | historical-reference | note | extension/packages/core/package.json | ADR 历史引用已删或改名的路径：extension/packages/core/package.json（现行位置：browser-extension/packages/core/package.json） |
| docs/adr/0038-single-license-and-version.md:11 | historical-reference | note | extension/packages/core/src/index.ts | ADR 历史引用已删或改名的路径：extension/packages/core/src/index.ts（现行位置：browser-extension/packages/core/src/index.ts） |
| docs/adr/0038-single-license-and-version.md:11 | historical-reference | note | extension/packages/extension/manifest.json | ADR 历史引用已删或改名的路径：extension/packages/extension/manifest.json（现行位置：browser-extension/packages/extension/manifest.json） |
| docs/adr/0038-single-license-and-version.md:11 | historical-reference | note | extension/packages/extension/package.json | ADR 历史引用已删或改名的路径：extension/packages/extension/package.json（现行位置：browser-extension/packages/extension/package.json） |
| docs/adr/0038-single-license-and-version.md:12 | historical-reference | note | extension/NOTICE | ADR 历史引用已删或改名的路径：extension/NOTICE（现行位置：browser-extension/NOTICE） |
| docs/adr/0040-monorepo-two-top-level-packages.md:18 | historical-reference | note | extension/pnpm-workspace.yaml | ADR 历史引用已删或改名的路径：extension/pnpm-workspace.yaml（现行位置：pnpm-workspace.yaml） |
