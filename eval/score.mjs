import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { metaPathFor, runsRoot, taskDir } from './lib/paths.mjs'
import { readJson } from './lib/util.mjs'

const judgeRoot = 'D:/dsh-eval/judge'
const tasks = ['t1', 't2']
const registry = readJson(join(runsRoot, 'registry.json')).filter(row => tasks.includes(row.task))

const rubricOf = task => readJson(join(taskDir(task), 'rubric.json'))

function pointsFor(task, result) {
  const rubric = rubricOf(task)
  const repoRows = rubric.objective.repo
  const byRepo = new Map((result.repo ?? []).map(row => [row.id, row]))
  const repo = repoRows.reduce((sum, row) => sum + (byRepo.get(row.id)?.passed ? row.max : 0), 0)
  let probe = 0
  if (task === 't1') probe = result.probes?.score ?? 0
  else {
    const byProbe = new Map((result.probes?.detail ?? []).map(row => [row.name, row]))
    for (const row of rubric.objective.probe) if (byProbe.get(row.id)?.passed) probe += row.max
  }
  return { probe, repo, total: probe + repo }
}

function blindScores(task) {
  const dirs = existsSync(judgeRoot)
    ? readdirSync(judgeRoot).filter(name => name.startsWith(`${task}-`) && !name.endsWith('.json'))
    : []
  const scores = new Map()
  for (const name of dirs) {
    const verdictFile = join(judgeRoot, name, 'verdict.json')
    if (!existsSync(verdictFile)) continue
    const verdict = JSON.parse(readFileSync(verdictFile, 'utf8'))
    const groupsFile = join(judgeRoot, 'groups.json')
    const groups = JSON.parse(readFileSync(groupsFile, 'utf8'))
    const group = groups[name] ?? []
    for (const row of verdict.cases ?? []) {
      const key = group.find(entry => entry.case === row.case)
      if (key) scores.set(key.run, row.total)
    }
  }
  return scores
}

const blind = { t1: blindScores('t1'), t2: blindScores('t2') }

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const rows = []
for (const row of registry) {
  const resultFile = join(row.worktree, 'bundle', 'result.json')
  if (!existsSync(resultFile)) {
    rows.push({ ...row, missing: true })
    continue
  }
  const result = JSON.parse(readFileSync(resultFile, 'utf8'))
  const points = pointsFor(row.task, result)
  const blindScore = blind[row.task].get(row.run) ?? null
  rows.push({ ...row, points, blind: blindScore, total: blindScore === null ? null : points.total + blindScore })
}

const cells = {}
for (const task of tasks) {
  for (const cond of ['a', 'b', 'c']) {
    const list = rows.filter(row => row.task === task && row.cond === cond)
    const totals = list.map(row => row.total).filter(value => value !== null)
    cells[`${task}:${cond}`] = {
      runs: list.map(row => row.run),
      totals,
      median: median(totals),
      objective: median(list.map(row => row.points?.total).filter(value => value !== undefined))
    }
  }
}
const diffOf = (task, left, right) => {
  const l = cells[`${task}:${left}`].median
  const r = cells[`${task}:${right}`].median
  return l === null || r === null ? null : l - r
}
const meanOrNull = values => {
  const list = values.filter(value => value !== null)
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null
}
const summary = {
  cells,
  AB: tasks.map(task => ({ task, diff: diffOf(task, 'a', 'b') })),
  BC: tasks.map(task => ({ task, diff: diffOf(task, 'b', 'c') })),
  meanAB: meanOrNull(tasks.map(task => diffOf(task, 'a', 'b'))),
  meanBC: meanOrNull(tasks.map(task => diffOf(task, 'b', 'c')))
}
console.log(JSON.stringify({ rows, summary }, null, 2))