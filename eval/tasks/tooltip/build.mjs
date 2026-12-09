import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { baseRef } from '../../lib/paths.mjs'
import { commitChanges, git, refExists, setRef } from '../../lib/git.mjs'
import { readText, writeText } from '../../lib/util.mjs'
import { repoRoot } from '../../lib/paths.mjs'

const taskRoot = dirname(fileURLToPath(import.meta.url))
const task = 't1'
const base = baseRef(task)
const removed = [
  'eval',
  'audit',
  'browser-extension/packages/extension/src/lib/tooltip.ts',
  'browser-extension/packages/extension/__tests__/tooltip.test.ts',
]
const probeSource = 'browser-extension/packages/extension/__tests__/tooltip.test.ts'
const forkCommit = '250b854'
const specPath = 'docs/specs/2026-12-08-extension-tooltips.md'
const specCut = '## 实施记录与验证边界'

function specBody() {
  const raw = git(['show', `${forkCommit}:${specPath}`])
  const cut = raw.indexOf(specCut)
  if (cut < 0) throw new Error(`spec section not found: ${specCut}`)
  return raw.slice(0, cut).trimEnd()
}

function promptText() {
  const contract = [
    '## 接口契约',
    '',
    '实现文件：`browser-extension/packages/extension/src/lib/tooltip.ts`。该文件必须导出下列公开接口，签名从 `src/popup/components/ui/TooltipLayer.tsx`、现有调用点和上面的规格推断：',
    '',
    '- `tooltipPosition`',
    '- `createTooltipInteraction`',
    '- `tooltipDescriptionIds`',
    '- `attachTooltips`',
    '',
    '常量（规格与现有测试据此）：触发器与提示框的垂直间距 8px；面板与视口的内边距 8px；打开延迟 450ms、关闭延迟 140ms；`max-width` 320px；`max-height` 取可用空间。',
    '',
    '现有组件、样式与 14 个 `data-tooltip` 触发器保持原样；不要新增依赖，不要修改现有测试与构建配置。',
    '',
    '验收命令：',
    '',
    '```bash',
    'pnpm --filter @wechatsync/extension test',
    'pnpm --filter @wechatsync/extension typecheck',
    '```',
    '',
  ].join('\n')
  return [
    '# 任务：实现扩展侧栏的提示框模块',
    '',
    '当前工作树里 `browser-extension/packages/extension/src/lib/tooltip.ts` 与其定向测试已被移除，其余代码完整。按下面的规格实现该模块，使其与现有 React 组件和样式协同工作。',
    '',
    specBody(),
    '',
    contract,
  ].join('\n')
}

function main() {
  const force = process.argv.includes('--force')
  const head = git(['rev-parse', 'HEAD']).trim()
  const created = !refExists(base) || force
  if (created) {
    const commit = commitChanges(head, { agentsContent: null, deletePaths: removed }, 'remove tooltip module and its tests')
    setRef(base, commit)
    console.log(`base branch ${base} -> ${commit}`)
  } else {
    console.log(`base branch ${base} already exists at ${git(['rev-parse', base]).trim()}`)
  }
  writeText(join(taskRoot, 'probe', 'tooltip.test.ts'), git(['show', `${forkCommit}:${probeSource}`]))
  writeText(join(taskRoot, 'prompt.md'), promptText())
  const baseCommit = git(['rev-parse', base]).trim()
  const probePath = join(taskRoot, 'probe', 'tooltip.test.ts')
  console.log(JSON.stringify({
    task,
    baseRef: base,
    baseCommit,
    head,
    probePath,
    probeBytes: readText(probePath).length,
    promptPath: join(taskRoot, 'prompt.md'),
    removed,
  }, null, 2))
  return baseCommit
}

main()
