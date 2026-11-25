// skill 包内文件路径集中在这里：node:path 只在这一层出现，
// 这样 src/skill-package.js 的 md ⇄ 对象纯函数可以被前端直接打包。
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
// 机器账本与散文同包同目录：SKILL.md 给人，rules.meta.json 给程序。
export function ledgerPath(home) {
  return join(packageDir(home), 'rules.meta.json')
}
export function stylePath(home, id) {
  return join(stylesDir(home), `${id}.md`)
}
