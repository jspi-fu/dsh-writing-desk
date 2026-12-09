import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseRef, taskDir } from './paths.mjs'
import { commitOf, refExists } from './git.mjs'

export function readTaskConfig(task) {
  const directory = taskDir(task)
  const configPath = join(directory, 'task.json')
  if (!existsSync(configPath)) throw new Error(`missing task config: ${configPath}`)
  return { ...JSON.parse(readFileSync(configPath, 'utf8')), directory }
}

export function loadTask(task) {
  const config = readTaskConfig(task)
  const ref = baseRef(task)
  if (!refExists(ref)) throw new Error(`missing base ref ${ref}; build the task base first`)
  return { ...config, baseRef: ref, baseCommit: commitOf(ref) }
}

export function readRubric(task) {
  const file = join(taskDir(task), 'rubric.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}
