import { readFileSync } from 'node:fs'
import { parseFrontmatter } from './skill-package.js'

const file = new URL('../skills/writing-desk-craft/SKILL.md', import.meta.url)
const { data } = parseFrontmatter(readFileSync(file, 'utf8'))

export const CRAFT_NAME = data.name
export const CRAFT_DESCRIPTION = data.description

export function craftBody() {
  return parseFrontmatter(readFileSync(file, 'utf8')).body
}
