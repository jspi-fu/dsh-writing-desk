import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from './skill-package.js'
import { formatRule, rulesGuide } from './skill-rules.js'
import { RULE_DESCRIPTION, RULE_PROVIDER_NAME } from './skill-names.js'
import { defaultStyle } from './style.js'
import { BRIDGE_ADAPTERS } from './platforms.js'
import { platformName } from './i18n.js'
import { readDispatchTargets } from './targets.js'

export const name = RULE_PROVIDER_NAME

export const inject = ['skills', 'writingDesk']

const DESCRIPTION = RULE_DESCRIPTION
const TASK_NAMES = ['craft', 'intent', 'write', 'review', 'polish', 'visual', 'rewrite', 'distill'].map(task => `writing-desk-${task}`)

function taskDefinition(taskName) {
  const directory = new URL(`../skills/${taskName}/`, import.meta.url)
  const file = new URL('SKILL.md', directory)
  const { data, body } = parseFrontmatter(readFileSync(file, 'utf8'))
  const context = readFileSync(new URL('../skills/shared/context.md', import.meta.url), 'utf8')
  return {
    name: data.name,
    description: data.description,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'bundled',
    provider: 'writing-desk',
    rank: 0,
    locator: taskName,
    path: fileURLToPath(file),
    resourceBase: { kind: 'directory', path: fileURLToPath(directory) },
    content: `${body.trim()}\n\n${context.trim()}`,
  }
}

function taskCandidate(taskName) {
  const { content, ...candidate } = taskDefinition(taskName)
  return candidate
}

function activeRules(state) {
  return (state.skills ?? []).filter(skill => !skill.sample && (skill.status === 'active' || skill.status === 'exported'))
}

function rulesBlock(rules) {
  const lines = rules.map(rule => formatRule(rule))
  return `${rulesGuide()}\n## 写作规则\n\n${lines.join('\n')}\n`
}

function platformsLine(style, targets) {
  const labels = (style.platforms ?? []).map(id => platformName(BRIDGE_ADAPTERS[id] ?? targets?.cms?.find(site => site.id === id)?.name ?? id))
  return labels.length ? '绑定平台：' + labels.join('、') : '未绑定平台，使用默认文风'
}

function rulesBody(state, targets) {
  const styles = (state.styles ?? []).filter(style => !style.sample)
  const fallback = defaultStyle(state)
  const rules = activeRules(state)
  const prose = (state.skillProse ?? []).filter(line => String(line ?? '').trim())
  const intro = '由图文创作台沉淀,每次加载实时读取工作台的风格卡与已生效规则(读取于 ' + new Date().toISOString().slice(0, 10) + ')。'
  if (!styles.length && !rules.length && !prose.length) {
    return '# 图文写作风格\n\n' + intro + '\n\n还没有沉淀个人风格。在图文创作台侧栏提炼风格卡、确认写作规则后,这里会实时给出要遵守的写法。'
  }
  const fallbackBlock = fallback ? '\n默认文风：' + fallback.name + '\n\n' + platformsLine(fallback, targets) + '\n' : ''
  const styleBlock = styles.length
    ? '\n## 文风\n\n' + styles.map(style => '### ' + style.name + '\n\n' + platformsLine(style, targets) + '\n\n' + (style.summary || '')).join('\n\n') + '\n\n按当前稿件从 writing_desk_read 返回的 style 读取目标文风；未绑定平台使用默认文风。\n'
    : ''
  const ruleBlock = rules.length ? rulesBlock(rules) : ''
  const proseBlock = prose.length ? '\n## 作者补充\n\n' + prose.join('\n') + '\n' : ''
  return '# 图文写作风格\n\n' + intro + '\n' + fallbackBlock + styleBlock + ruleBlock + proseBlock
}

function rulesCandidate() {
  return {
    name: RULE_PROVIDER_NAME,
    description: DESCRIPTION,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'custom',
    provider: 'writing-desk',
    rank: 0,
    locator: RULE_PROVIDER_NAME,
  }
}

export function apply(ctx) {
  const desk = ctx.get('writingDesk')
  if (!desk) throw new Error('writingDesk 服务不可用:创作模式的 skill 需要宿主工作台提供 Store')
  ctx.skills.registerProvider(() => ({
    name: 'writing-desk',
    async list() {
      return [rulesCandidate(), ...TASK_NAMES.map(taskCandidate)]
    },
    async get(candidateItem) {
      if (candidateItem?.name === RULE_PROVIDER_NAME) {
        const state = await desk.store.read()
        return { ...rulesCandidate(), content: rulesBody(state, await readDispatchTargets()) }
      }
      if (TASK_NAMES.includes(candidateItem?.name)) return taskDefinition(candidateItem.name)
      return undefined
    },
  }))
}
