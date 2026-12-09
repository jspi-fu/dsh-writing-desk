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
  console.log(`install-hooks: core.hooksPath 已经是 ${configured}，未覆盖；要启用注释闸门，把该目录的 pre-commit 指向 node scripts/comment-lint.mjs`)
  process.exit(0)
}

const result = git('config', 'core.hooksPath', hooks)
if (result.status !== 0) {
  console.error(result.stderr.trim())
  process.exit(1)
}
console.log(`install-hooks: core.hooksPath -> ${hooks}，提交前会跑注释闸门`)
