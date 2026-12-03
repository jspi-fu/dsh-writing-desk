// 创作模式的 skill provider(ADR 0006):两个 skill,一个实时、一个静态。
// 本模块是 Cordis 插件,只被 cordis.patch.yml 里 preset-writing 的 plugins 子项挂载:
// ctx.skills.registerProvider 落在挂载 scope(preset 层)的 skill 注册表里,
// 其他模式看不到;绝不进全局 composition(工单 #55)。
// - writing-desk-rules:内容不落文件,每次 get 实时读工作台状态,风格卡与已生效规则改动即时生效
//   (用户风格与已确认规则由 skill 包文件真源提供,store.read() 每次重读文件)。
// - writing-desk-craft:图文写作法(意图单/声纹/审读/润色),静态正文见 craft-skill.js。
// Provider 形态按 @deepseek-ai/dsh-skill 的 SkillProvider 接口(name/list/get)。

import { CRAFT_DESCRIPTION, CRAFT_NAME, craftBody } from './craft-skill.js'
import { DISTILL_DESCRIPTION, DISTILL_NAME, distillBody } from './distill-skill.js'
import { formatRule, rulesGuide } from './skill-rules.js'
import { RULE_DESCRIPTION, RULE_PROVIDER_NAME } from './skill-names.js'
import { activeStyle, styleToVoice } from './style.js'

export const name = RULE_PROVIDER_NAME

export const inject = ['skills', 'writingDesk']

// 顶层 context pointer:只留一个触发词「动笔前」,用「腔调」锚定本 skill,
// 并把流程手艺的分支指给 writing-desk-craft,免得两个 skill 抢同一类请求。
const DESCRIPTION = RULE_DESCRIPTION

/** 生效中的规则:示例规则不是作者的风格,不进 skill 包。 */
function activeRules(state) {
  return (state.skills ?? []).filter(skill => !skill.sample && (skill.status === 'active' || skill.status === 'exported'))
}

/** 当前风格卡:预设模板不是作者的腔调,只认用户自己的卡。 */
function userStyle(state) {
  const style = activeStyle(state)
  return style && !style.preset ? style : null
}

function rulesBlock(rules) {
  const lines = rules.map(rule => formatRule(rule))
  return `${rulesGuide()}\n## 写作规则\n\n${lines.join('\n')}\n`
}

/** 组装 rules skill 正文(Markdown body;元数据已由 provider 字段承载,不带 front-matter)。 */
function rulesBody(state) {
  const style = userStyle(state)
  const rules = activeRules(state)
  // 用户直接写在 SKILL.md 里的散文：文件是给模型读的，这些话也要跟着进会话。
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

/** 候选与完整定义共用一份摘要;rules 内容在 get 时实时读。 */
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

/** 注册进挂载 scope(preset 层)的 skill 注册表。 */
export function apply(ctx) {
  const desk = ctx.get('writingDesk')
  if (!desk) throw new Error('writingDesk 服务不可用:创作模式的 skill 需要宿主工作台提供 Store')
  ctx.skills.registerProvider(() => ({
    name: 'writing-desk',
    // 列表结果里只有稳定的摘要;rules 正文一律 get 时现读,注册表缓存不会藏旧规则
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
