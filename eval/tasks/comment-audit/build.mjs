import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { baseRef, repoRoot } from '../../lib/paths.mjs'
import { blobOf, commitChanges, git, refExists, setRef } from '../../lib/git.mjs'

const task = 't2'
const taskRoot = dirname(fileURLToPath(import.meta.url))
const base = baseRef(task)
const targetPath = 'dsh-plugin/native/helper.mjs'

function main() {
  const force = process.argv.includes('--force')
  const head = git(['rev-parse', 'HEAD'], { cwd: repoRoot }).trim()
  let baseCommit = head
  if (!refExists(base) || force) {
    const metaEntries = git(['ls-tree', '-r', '-z', '--name-only', head, '--', 'eval', 'audit']).split('\0').filter(Boolean)
    if (metaEntries.length) baseCommit = commitChanges(head, { deletePaths: ['eval', 'audit'] }, 'chore: baseline')
    setRef(base, baseCommit)
    console.log(`base branch ${base} -> ${baseCommit}${metaEntries.length ? ' (eval/audit stripped)' : ''}`)
  } else {
    console.log(`base branch ${base} already exists at ${git(['rev-parse', base]).trim()}`)
    baseCommit = git(['rev-parse', base]).trim()
  }
  if (blobOf(baseCommit, targetPath) === null) throw new Error(`target file missing at base commit: ${targetPath}`)
  console.log(JSON.stringify({ task, baseRef: base, baseCommit, head, targetPath, taskRoot, evalStripped: true }, null, 2))
}

main()
