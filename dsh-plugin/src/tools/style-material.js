import { applyOps } from '../ops.js'
import { buildStyleMaterial, collectStyleReadings } from '../style-material.js'
import { publishedEntries, workHasText, workOfId } from '../work.js'
import { invalid, stringList } from './shared.js'

export function styleMaterialTool(desk, sessionQueryOf) {
  return {
    name: 'writing_desk_style_material',
    description: '读取作品各目标最新成功稿、相关当前稿与全部关联会话。重复正文合并，同一作品保留一个支持样本；返回材料、缺失原因和作品条目。',
    parameters: {
      type: 'object',
      properties: { workIds: { type: 'array', items: { type: 'string' }, description: '作品 ID，一次最多 6 个，重复 ID 合并。' } },
      required: ['workIds'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          material: { type: 'string', description: '现有风格与规则、稿件及会话正文，包在 <material> 中。' },
          missing: { type: 'array', description: '材料缺失的作品及原因。' },
          entries: { type: 'array', description: '每个作品一条，含 workId/title/state/messages/hasTranscript/support。' },
        },
        required: ['material', 'missing', 'entries'],
        additionalProperties: false,
      },
      render(_args, value) {
        const names = value.missing.map(row => `《${row.title}》`).join('、')
        return [{ type: 'text', text: names ? `材料已备好；${names}有材料缺失，原因见 missing。` : '材料已备好，每篇均有创作对话。' }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      const workIds = [...new Set(stringList(args.workIds ?? [], 'workIds'))]
      if (!workIds.length) throw invalid('workIds 至少给一个')
      if (workIds.length > 6) throw invalid('workIds 一次最多 6 篇')
      const state = await desk.store.read()
      const works = workIds.map(id => workOfId(state, id)).filter(Boolean)
      if (works.length !== workIds.length) throw invalid('这些作品不在工作台里')
      if (works.some(work => !workHasText(work) && !publishedEntries(work).length)) throw invalid('所选作品还没有正文')
      const readings = await collectStyleReadings(works, sessionQueryOf())
      const { material, missing, entries } = buildStyleMaterial(state, works, readings)
      const withArticle = works.filter(work => workHasText(work) || publishedEntries(work).some(row => row.snapshot?.article?.trim()))
      if (withArticle.length) {
        await desk.store.mutate('登记提炼过的作品', draft => {
          const { errors } = applyOps(draft, withArticle.map(work => ({ op: 'mark_work_distilled', id: work.id })))
          if (errors.length) throw new Error(errors[0])
        }, { undoable: false })
      }
      return { material, missing: missing.map(row => ({ title: row.title, reason: row.reason })), entries }
    },
  }
}
