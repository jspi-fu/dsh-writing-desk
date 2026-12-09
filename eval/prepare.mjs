import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { conditionsRoot, newRunId, runsRoot, resolveCondition, resolveRep, resolveTask } from './lib/paths.mjs'
import { addDetachedWorktree, appendWorktreeExcludes, gitSpawn, removeWorktree, statusPorcelain } from './lib/git.mjs'
import { ensureConditionCommit, readCondition, resolveBase } from './lib/condition.mjs'
import { combinedOutput, outputTail, runPnpm } from './lib/proc.mjs'
import { describeFiles, ensureDir, instructionFiles, readJson, writeJson } from './lib/util.mjs'

const EXCLUDES = ['META.json', 'opens.json', 'bundle/']
const INSTALL_TIMEOUT = 600000
const REGISTRY = 'registry.json'

function readRegistry() {
  const file = join(runsRoot, REGISTRY)
  return existsSync(file) ? readJson(file) : []
}

function writeRegistry(rows) {
  writeJson(join(runsRoot, REGISTRY), rows)
}

function main() {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      cond: { type: 'string' },
      rep: { type: 'string' },
      force: { type: 'boolean' },
      'skip-install': { type: 'boolean' },
    },
  })
  const task = resolveTask(values.task ?? '')
  const cond = resolveCondition(values.cond ?? '')
  const rep = resolveRep(values.rep ?? '')
  const base = resolveBase(task)
  const condition = readCondition(conditionsRoot, cond)
  const ensured = ensureConditionCommit(task, condition, base.commit)
  ensureDir(runsRoot)
  const registry = readRegistry()
  const previous = registry.find(row => row.task === task && row.cond === cond && row.rep === rep)
  if (previous && !values.force) throw new Error(`run already prepared for task ${task} cond ${cond} rep ${rep}: ${previous.run} (use --force to replace)`)
  if (previous) {
    removeWorktree(previous.worktree)
    writeRegistry(registry.filter(row => row !== previous))
  }
  gitSpawn(['worktree', 'prune'])
  const name = newRunId(task)
  const target = join(runsRoot, name)
  addDetachedWorktree(target, ensured.commit)
  appendWorktreeExcludes(target, EXCLUDES)
  const meta = {
    task,
    cond,
    rep,
    run: name,
    startCommit: ensured.commit,
    baseRef: base.ref,
    baseCommit: base.commit,
    conditionRef: ensured.ref,
    conditionHash: condition.hash,
    conditionDeleted: ensured.effectiveDeleted,
    evalStripped: true,
    auditStripped: true,
    worktree: target,
    createdAt: new Date().toISOString(),
    instructionFiles: describeFiles(target, instructionFiles(target)),
    install: null,
    dirtyAfterPrepare: null,
  }
  writeJson(join(target, 'META.json'), meta)
  if (!values['skip-install']) {
    const install = runPnpm(['install', '--offline', '--frozen-lockfile'], { cwd: target, timeoutMs: INSTALL_TIMEOUT })
    meta.install = {
      command: install.command,
      exitCode: install.exitCode,
      durationMs: install.durationMs,
      summary: outputTail(combinedOutput(install), 2000),
    }
    writeJson(join(target, 'META.json'), meta)
    if (install.exitCode !== 0) throw new Error(`pnpm install failed in ${target} (exit ${install.exitCode})`)
  }
  meta.dirtyAfterPrepare = statusPorcelain(target)
  writeJson(join(target, 'META.json'), meta)
  writeRegistry([...readRegistry().filter(row => row.run !== name), {
    run: name,
    task,
    cond,
    rep,
    startCommit: meta.startCommit,
    baseCommit: meta.baseCommit,
    worktree: target,
    createdAt: meta.createdAt,
  }])
  console.log(JSON.stringify({
    run: name,
    task,
    cond,
    rep,
    worktree: target,
    startCommit: meta.startCommit,
    baseCommit: meta.baseCommit,
    baseRef: meta.baseRef,
    conditionRef: meta.conditionRef,
    conditionDeleted: meta.conditionDeleted,
    evalStripped: meta.evalStripped,
    auditStripped: meta.auditStripped,
    instructionFiles: meta.instructionFiles.map(row => row.path),
    install: meta.install ? { exitCode: meta.install.exitCode, durationMs: meta.install.durationMs } : null,
    dirtyAfterPrepare: meta.dirtyAfterPrepare,
    registry: join(runsRoot, REGISTRY),
  }, null, 2))
}

main()
