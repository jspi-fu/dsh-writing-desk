import { CRAFT_DESCRIPTION, CRAFT_NAME, craftBody } from './craft-skill.js'
import { DISTILL_DESCRIPTION, DISTILL_NAME, distillBody } from './distill-skill.js'
import { formatRule, rulesGuide } from './skill-rules.js'
import { RULE_DESCRIPTION, RULE_PROVIDER_NAME } from './skill-names.js'
import { activeStyle, styleToVoice } from './style.js'

export const name = RULE_PROVIDER_NAME

export const inject = ['skills', 'writingDesk']

const DESCRIPTION = RULE_DESCRIPTION

function activeRules(state) {
  return (state.skills ?? []).filter(skill => !skill.sample && (skill.status === 'active' || skill.status === 'exported'))
}

function userStyle(state) {
  const style = activeStyle(state)
  return style && !style.preset ? style : null
}

function rulesBlock(rules) {
  const lines = rules.map(rule => formatRule(rule))
  return `${rulesGuide()}\n## 写作规则\n\n${lines.join('\n')}\n`
}

function rulesBody(state) {
  const style = userStyle(state)
  const rules = activeRules(state)
  const prose = (state.skillProse ?? []).filter(line => String(line ?? '').trim())
  const intro = `由图文创作台沉淀,每次加载实时读取工作台的风格卡与已生效规则(读取于 ${new Date().toISOString().slice(0, 10)})。`
  if (!style && !rules.length && !prose.length) {
    return `# 图文写作风格\n\n${intro}\n\n还没有沉淀个人风格。在图文创作台侧栏提炼风格卡、确认写作规则后,这里会实时给出要遵守的写法。`
  }
  const styleBlock = style ? `\n## 风格:${style.name}\n\n${styleToVoice(style)}\n` : ''
  const ruleBlock = rules.length ? rulesBlock(rules) : ''
  const proseBlock = prose.length ? `\n## 作者补充\n\n${prose.join('\n')}\n` : ''
  return `# 图文写作风格\n\n${intro}\n${styleBlock}${ruleBlock}${proseBlock}`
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

function craftCandidate() {
  return {
    name: CRAFT_NAME,
    description: CRAFT_DESCRIPTION,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'custom',
    provider: 'writing-desk',
    rank: 0,
    locator: CRAFT_NAME,
  }
}

function distillCandidate() {
  return {
    name: DISTILL_NAME,
    description: DISTILL_DESCRIPTION,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'custom',
    provider: 'writing-desk',
    rank: 0,
    locator: DISTILL_NAME,
  }
}

export function apply(ctx) {
  const desk = ctx.get('writingDesk')
  if (!desk) throw new Error('writingDesk 服务不可用:创作模式的 skill 需要宿主工作台提供 Store')
  ctx.skills.registerProvider(() => ({
    name: 'writing-desk',
    async list() {
      return [rulesCandidate(), craftCandidate(), distillCandidate()]
    },
    async get(candidateItem) {
      if (candidateItem?.name === RULE_PROVIDER_NAME) {
        const state = await desk.store.read()
        return { ...rulesCandidate(), content: rulesBody(state) }
      }
      if (candidateItem?.name === CRAFT_NAME) {
        return { ...craftCandidate(), content: craftBody() }
      }
      if (candidateItem?.name === DISTILL_NAME) {
        return { ...distillCandidate(), content: distillBody() }
      }
      return undefined
    },
  }))
}
