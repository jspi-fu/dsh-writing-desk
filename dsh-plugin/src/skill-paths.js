import { join } from 'node:path'
import { SKILL_PACKAGE_NAME } from './skill-names.js'

const SKILL_NAME = SKILL_PACKAGE_NAME

export function packageDir(home) {
  return join(home, 'skills', SKILL_NAME)
}
export function skillPath(home) {
  return join(packageDir(home), 'SKILL.md')
}
export function stylesDir(home) {
  return join(packageDir(home), 'styles')
}
export function ledgerPath(home) {
  return join(packageDir(home), 'rules.meta.json')
}
export function stylePath(home, id) {
  return join(stylesDir(home), `${id}.md`)
}
