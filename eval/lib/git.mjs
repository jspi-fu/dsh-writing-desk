import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { repoRoot } from './paths.mjs'

export function gitSpawn(args, options = {}) {
  const { cwd = repoRoot, input, encoding = 'utf8', env } = options
  return spawnSync('git', args, {
    cwd,
    input,
    encoding,
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ...env },
  })
}

export function git(args, options = {}) {
  const result = gitSpawn(args, options)
  if (result.status !== 0) {
    const detail = result.stderr ? String(result.stderr).trim() : String(result.error ?? '')
    throw new Error(`git ${args.join(' ')} failed: ${detail}`)
  }
  return result.stdout
}

export function refExists(ref) {
  return gitSpawn(['show-ref', '--verify', '--quiet', ref]).status === 0
}

export const commitOf = ref => git(['rev-parse', '--verify', `${ref}^{commit}`]).trim()

export function headCommit(cwd = repoRoot) {
  return git(['rev-parse', 'HEAD'], { cwd }).trim()
}

export function commitSubject(commit) {
  return git(['log', '-1', '--format=%s', commit]).trim()
}

export function blobOf(ref, path) {
  const result = gitSpawn(['show', `${ref}:${path}`], { encoding: null })
  return result.status === 0 ? result.stdout : null
}

function treePaths(baseCommit, path) {
  const output = git(['ls-tree', '-r', '-z', '--name-only', baseCommit, '--', path])
  return output.split('\0').filter(Boolean)
}

export function commitChanges(baseCommit, { agentsContent = null, deletePaths = [] }, message) {
  const indexFile = join(tmpdir(), `dsh-eval-index-${randomUUID()}.idx`)
  const env = { ...process.env, GIT_INDEX_FILE: indexFile }
  try {
    git(['read-tree', baseCommit], { env })
    for (const path of deletePaths) {
      for (const entry of treePaths(baseCommit, path)) {
        git(['update-index', '--force-remove', '--', entry], { env })
      }
    }
    if (agentsContent !== null) {
      const blob = git(['hash-object', '-w', '--stdin'], { env, input: agentsContent }).trim()
      git(['update-index', '--add', '--cacheinfo', `100644,${blob},AGENTS.md`], { env })
    }
    const tree = git(['write-tree'], { env }).trim()
    return git(['commit-tree', tree, '-p', baseCommit, '-m', message], { env }).trim()
  } finally {
    rmSync(indexFile, { force: true })
  }
}

export const setRef = (ref, commit) => git(['update-ref', ref, commit])

export function addDetachedWorktree(path, commit) {
  git(['worktree', 'add', '--detach', path, commit])
}

export function removeWorktree(path) {
  const removed = gitSpawn(['worktree', 'remove', '--force', path])
  if (removed.status === 0) return
  if (existsSync(path)) {
    rmSync(path, { recursive: true, force: true })
  }
  gitSpawn(['worktree', 'prune'])
}

export function worktreeExcludePath(worktreePath) {
  const raw = git(['rev-parse', '--git-path', 'info/exclude'], { cwd: worktreePath }).trim()
  return isAbsolute(raw) ? raw : resolve(worktreePath, raw)
}

export function appendWorktreeExcludes(worktreePath, entries) {
  const file = worktreeExcludePath(worktreePath)
  const existing = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : []
  const missing = entries.filter(entry => !existing.includes(entry))
  if (!missing.length) return file
  const prefix = existing.length && !existing[existing.length - 1].endsWith('\n') ? '\n' : ''
  writeFileSync(file, `${existing.join('\n')}${prefix}${missing.join('\n')}\n`)
  return file
}

export const statusPorcelain = worktreePath => git(['status', '--porcelain=v1'], { cwd: worktreePath }).trim()
