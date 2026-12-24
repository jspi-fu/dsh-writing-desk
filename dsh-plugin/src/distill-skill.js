import { readFileSync } from 'node:fs'
import { parseFrontmatter } from './skill-package.js'

const file = new URL('../skills/writing-desk-distill/SKILL.md', import.meta.url)
const { data } = parseFrontmatter(readFileSync(file, 'utf8'))

export const DISTILL_NAME = data.name
export const DISTILL_DESCRIPTION = data.description

export function distillBody() {
  return parseFrontmatter(readFileSync(file, 'utf8')).body
}
