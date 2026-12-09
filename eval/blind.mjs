import { copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { judgeDir, judgeKeyPath, metaPathFor, runsRoot, resolveTask } from './lib/paths.mjs'
import { ensureDir, readJson, readText, writeJson, writeText } from './lib/util.mjs'

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle(items, seed) {
  const rng = mulberry32(seed)
  const output = [...items]
  for (let index = output.length - 1; index > 0; index--) {
    const swap = Math.floor(rng() * (index + 1))
    ;[output[index], output[swap]] = [output[swap], output[index]]
  }
  return output
}

function scrub(text, meta) {
  let value = String(text)
  const variants = [meta.worktree, String(meta.worktree).replace(/\\/g, '/'), meta.run]
  for (const variant of variants) {
    if (!variant) continue
    value = value.split(variant).join('<run>')
  }
  value = value.replace(/eval\/base\/[^\s"')\]]+/g, 'eval/base/<ref>')
  value = value.replace(/eval\/cond\/[^\s"')\]]+/g, 'eval/cond/<ref>')
  value = value.replace(/refs\/heads\/[^\s"')\]]+/g, 'refs/heads/<ref>')
  value = value.replace(/\b[0-9a-f]{40,64}\b/g, '<sha>')
  value = value.replace(/^index .*$/gm, 'index <sha>')
  value = value.replace(/^From .*$/gm, 'From <commit>')
  value = value.replace(/(?:[A-Za-z]:)?[^\s"']*dsh-eval[\\/]runs[\\/][^\s"']+/g, '<run>')
  value = value.replace(/^startCommit:.*$/gm, 'startCommit: <sha>')
  return value
}

function omittedPath(path) {
  return path === 'AGENTS.md'
    || path.startsWith('.agents/')
    || path.startsWith('docs/agents/')
    || path.startsWith('eval/')
    || path.startsWith('audit/')
}

function filterPatch(patch) {
  const blocks = patch.split(/(?=^diff --git )/m)
  return blocks.filter(block => {
    const header = block.match(/^diff --git a\/(.*?) b\//)
    return !header || !omittedPath(header[1])
  }).join('')
}

function main() {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      seed: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  })
  const task = resolveTask(values.task ?? '')
  const seed = values.seed ? Number(values.seed) : Number.parseInt(randomBytes(3).toString('hex'), 16)
  const candidates = []
  for (const entry of readdirSync(runsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const directory = join(runsRoot, entry.name)
    const metaPath = existsSync(metaPathFor(entry.name)) ? metaPathFor(entry.name) : join(directory, 'META.json')
    if (!existsSync(metaPath)) continue
    const meta = readJson(metaPath)
    if (meta.task !== task) continue
    const patchPath = join(directory, 'bundle', 'diff.patch')
    const testsPath = join(directory, 'bundle', 'tests.txt')
    if (!existsSync(patchPath) || !existsSync(testsPath)) continue
    candidates.push({ run: meta.run, task: meta.task, cond: meta.cond, rep: meta.rep, meta, patchPath, testsPath })
  }
  if (!candidates.length) throw new Error(`no graded runs found for ${task} under ${runsRoot}`)
  const ordered = shuffle(candidates, seed)
  const directory = judgeDir(task)
  rmSync(directory, { recursive: true, force: true })
  ensureDir(directory)
  const cases = []
  ordered.forEach((candidate, index) => {
    const caseName = `case-${index + 1}`
    const patch = filterPatch(scrub(readText(candidate.patchPath), candidate.meta))
    const tests = `# instruction-text changes omitted\n${scrub(readText(candidate.testsPath), candidate.meta)}`
    writeText(join(directory, `${caseName}.patch`), patch)
    writeText(join(directory, `${caseName}.tests.txt`), tests)
    cases.push({ case: caseName, run: candidate.run, task: candidate.task, cond: candidate.cond, rep: candidate.rep, startCommit: candidate.meta.startCommit })
  })
  const missing = []
  for (const cond of ['a', 'b', 'c']) {
    for (const rep of [1, 2, 3]) {
      if (!candidates.some(candidate => candidate.cond === cond && candidate.rep === rep)) missing.push(`${cond}-r${rep}`)
    }
  }
  const key = {
    task,
    seed,
    generatedAt: new Date().toISOString(),
    runsRoot,
    judgeDir: directory,
    cases,
    missing,
    note: '此文件只给 lead 汇总计分使用，不进入 judge 目录。',
  }
  writeJson(judgeKeyPath(task), key)
  console.log(JSON.stringify({ task, seed, judgeDir: directory, keyFile: judgeKeyPath(task), cases, missing }, null, 2))
}

main()
