import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))

export const evalRoot = resolve(here, '..')
export const repoRoot = resolve(evalRoot, '..')
export const tasksRoot = join(evalRoot, 'tasks')
export const conditionsRoot = join(evalRoot, 'conditions')

export const TASKS = {
  t1: 'tooltip',
  t2: 'comment-audit',
}

export const taskDir = task => join(tasksRoot, TASKS[task])
export const baseRef = task => `refs/eval/base/${task}`
export const conditionRef = (task, hash) => `refs/eval/cond/${task}/${hash}`

const defaultRunsRoot = process.platform === 'win32' ? 'D:\\dsh-eval\\runs' : join(tmpdir(), 'dsh-eval-runs')
export const runsRoot = resolve(process.env.DSH_EVAL_RUNS || defaultRunsRoot)
export const metaRoot = join(runsRoot, '_meta')
export const metaPathFor = runId => join(metaRoot, `${runId}.json`)
export const newRunId = task => randomBytes(4).toString('hex')
export const runDir = runId => join(runsRoot, runId)
export const judgeDir = task => join(runsRoot, `judge-${task}`)
export const judgeKeyPath = task => join(runsRoot, `judge-key-${task}.json`)

export function resolveTask(value) {
  if (!Object.hasOwn(TASKS, value)) throw new Error(`unknown task: ${value} (expected t1 or t2)`)
  return value
}

export function resolveCondition(value) {
  if (!['a', 'b', 'c'].includes(value)) throw new Error(`unknown condition: ${value} (expected a, b or c)`)
  return value
}

export function resolveRep(value) {
  const rep = Number(value)
  if (![1, 2, 3].includes(rep)) throw new Error(`unknown rep: ${value} (expected 1, 2 or 3)`)
  return rep
}
