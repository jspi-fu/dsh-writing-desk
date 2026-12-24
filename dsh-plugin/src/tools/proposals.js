import { applyOps } from '../ops.js'
import { invalid } from './shared.js'

export function addRuleTool(desk) {
  return {
    name: 'writing_desk_add_rule',
    description: '保存一条候选写作规则及观察、原文证据和支持作品数。候选保持待确认，作者接受后才生效。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '规则短名，最多 20 字。' },
        rule: { type: 'string', description: '规则正文。' },
        observation: { type: 'string', description: '在样本中反复出现的可定位现象。' },
        evidence: { type: 'string', description: '原文出处与摘录。' },
        support: { type: 'number', minimum: 0, description: '支持该特征的独立作品数。' },
      },
      required: ['name', 'rule'],
    },
    output: {
      schema: { type: 'object', properties: { proposed: { type: 'boolean' } }, required: ['proposed'], additionalProperties: false },
      render() { return [{ type: 'text', text: '规则候选已保存，等作者确认后生效。' }] },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      if (typeof args.name !== 'string' || !args.name.trim() || typeof args.rule !== 'string' || !args.rule.trim()) throw invalid('规则需要名字和正文')
      const fields = { op: 'add_skill', name: args.name.trim().slice(0, 20), rule: args.rule.trim().slice(0, 500), origin: 'distilled', status: 'proposed' }
      if (typeof args.observation === 'string') fields.observation = args.observation.slice(0, 200)
      if (typeof args.evidence === 'string') fields.evidence = args.evidence.slice(0, 1000)
      if (typeof args.support === 'number' && Number.isFinite(args.support)) fields.support = Math.max(0, Math.floor(args.support))
      await desk.store.mutate('会话提议规则', draft => {
        const { errors } = applyOps(draft, [fields])
        if (errors.length) throw new Error(errors[0])
      })
      return { proposed: true }
    },
  }
}

export function addStyleTool(desk) {
  return {
    name: 'writing_desk_add_style',
    description: '保存新风格或已有风格的候选改动，返回提案 ID。默认不改生效卡、不切换当前风格；显式 activate 可接受并切换。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '风格名，最多 20 字；新卡必填，迭代时省略即沿用。' },
        summary: { type: 'string', description: '整体特征。' },
        tone: { type: 'string', description: '语气和态度。' },
        sentences: { type: 'string', description: '句式和断句。' },
        opening: { type: 'string', description: '开头方式。' },
        structure: { type: 'string', description: '内容组织。' },
        logic: { type: 'string', description: '论证方式。' },
        story: { type: 'string', description: '叙事和举例。' },
        flow: { type: 'string', description: '衔接方式。' },
        words: { type: 'array', items: { type: 'string' }, description: '常用原话，最多 8 个。' },
        avoid: { type: 'array', items: { type: 'string' }, description: '作者避用的表达，最多 5 个。' },
        samples: { type: 'array', items: { type: 'string' }, description: '代表原句，最多 6 句。' },
        styleId: { type: 'string', description: '已有风格卡 ID；只为它保存候选更新。' },
        activate: { type: 'boolean', default: false, description: '仅作者明确要求本次接受并切换风格时传 true。' },
      },
      required: [],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          styleId: { type: 'string' },
          proposalId: { type: 'string' },
          proposed: { type: 'boolean' },
          updated: { type: 'boolean' },
          activated: { type: 'boolean' },
        },
        required: ['styleId', 'proposalId', 'proposed', 'updated', 'activated'],
        additionalProperties: false,
      },
      render(_args, value) {
        return [{ type: 'text', text: value.activated ? '风格已按作者要求接受并切换。' : value.updated ? '风格卡候选更新已保存，生效卡未改动。' : '候选风格已保存，当前风格未改动。' }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      const styleId = typeof args.styleId === 'string' ? args.styleId.trim() : ''
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 20) : ''
      const fields = { op: 'propose_style', ...(styleId ? { styleId } : {}), ...(name ? { name } : {}) }
      for (const key of ['summary', 'tone', 'sentences', 'opening', 'structure', 'logic', 'story', 'flow']) {
        if (typeof args[key] === 'string') fields[key] = args[key].slice(0, 200)
      }
      for (const [key, limit] of [['words', 8], ['avoid', 5], ['samples', 6]]) {
        if (Array.isArray(args[key])) fields[key] = args[key].filter(row => typeof row === 'string').slice(0, limit)
      }
      return desk.store.mutate('会话提炼风格候选', draft => {
        const existing = styleId ? (draft.styles ?? []).find(row => row.id === styleId) : null
        if (styleId && !existing) throw invalid(`找不到风格卡 ${styleId}`)
        if (!existing && !name) throw invalid('风格需要名字')
        if (existing && Object.keys(fields).length <= 2) throw invalid('至少给一个候选改动字段')
        const { receipts, errors } = applyOps(draft, [fields])
        if (errors.length) throw new Error(errors[0])
        const proposalId = receipts[0]?.target
        if (!proposalId) throw new Error('风格候选没有返回提案 ID')
        if (args.activate === true) {
          const { errors: more } = applyOps(draft, [{ op: 'accept_style_proposal', id: proposalId, activate: true }])
          if (more.length) throw new Error(more[0])
        }
        return { styleId: existing?.id ?? proposalId, proposalId, proposed: args.activate !== true, updated: Boolean(existing), activated: args.activate === true }
      })
    },
  }
}
