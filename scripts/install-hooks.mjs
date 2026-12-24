import { spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const hooks = '.githooks'

function git(...args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' })
}

if (git('rev-parse', '--git-dir').status !== 0) process.exit(0)

const current = git('config', '--get', 'core.hooksPath')
const configured = current.status === 0 ? current.stdout.trim() : ''
if (configured === hooks) process.exit(0)
if (configured !== '') {
  console.error(`install-hooks: core.hooksPath 已经是 ${configured}，未覆盖。本仓库的提交前检查不会自动运行；提交前请执行 pnpm verify，或把该目录的 pre-commit 指向 .githooks/pre-commit`)
  process.exit(0)
}

const result = git('config', 'core.hooksPath', hooks)
if (result.status !== 0) {
  console.error(result.stderr.trim())
  process.exit(1)
}
console.log(`install-hooks: core.hooksPath -> ${hooks}，提交前会检查暂存快照的注释与文档`)
