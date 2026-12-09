import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseRef, conditionRef, resolveTask } from './paths.mjs'
import { blobOf, commitOf, commitChanges, refExists, setRef } from './git.mjs'
import { sha256 } from './util.mjs'

export function readCondition(conditionsRoot, cond) {
  const directory = join(conditionsRoot, cond)
  const agentsPath = join(directory, 'AGENTS.md')
  const deletedPath = join(directory, 'deleted.txt')
  const agents = existsSync(agentsPath) ? readFileSync(agentsPath) : null
  const deleted = existsSync(deletedPath)
    ? readFileSync(deletedPath, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : []
  const hash = sha256(`agents:${agents ? sha256(agents) : 'base'}\ndeleted:${deleted.join('\n')}`).slice(0, 8)
  return { id: cond, directory, agents, deleted, hash }
}

export function ensureConditionCommit(task, condition, baseCommit) {
  const ref = conditionRef(task, condition.hash)
  const effectiveDeleted = condition.deleted.filter(path => blobOf(baseCommit, path) !== null)
  if (refExists(ref)) return { ref, commit: commitOf(ref), created: false, effectiveDeleted }
  let commit = baseCommit
  if (condition.agents !== null || effectiveDeleted.length) {
    commit = commitChanges(baseCommit, { agentsContent: condition.agents, deletePaths: effectiveDeleted }, 'chore: project notes')
  }
  setRef(ref, commit)
  return { ref, commit, created: true, effectiveDeleted }
}

export function resolveBase(task) {
  const resolved = resolveTask(task)
  const ref = baseRef(resolved)
  if (!refExists(ref)) {
    throw new Error(`missing base ref ${ref}; run node eval/tasks/${resolved === 't1' ? 'tooltip' : 'comment-audit'}/build.mjs first`)
  }
  return { task: resolved, ref, commit: commitOf(ref) }
}
