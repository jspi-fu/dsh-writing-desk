import { applyOps } from '../ops.js'
import { BRIDGE_ADAPTERS } from '../platforms.js'
import { isKnownDraftTarget, readDispatchTargets } from '../targets.js'
import { draftOf, GENERAL_DRAFT, workOfId } from '../work.js'
import { invalid } from './shared.js'

const WRITE_FIELDS = ['title', 'coverText', 'digest', 'article', 'tags', 'cover', 'images', 'intent', 'review', 'workflow', 'themeId', 'accountName']
const ADAPTERS = Object.entries(BRIDGE_ADAPTERS).map(([id, label]) => `${label}=${id}`).join('、')

export function writeTool(desk) {
  return {
    name: 'writing_desk_write',
    description: '写回一个作品的指定稿件，返回独立修订号。create=true 原子创建平台稿并写字段；普通写入校验目标稿 rev，可附来源版本核验并更新来源标记。',
    parameters: {
      type: 'object',
      properties: {
        workId: { type: 'string', description: '作品 ID。' },
        draftId: { type: 'string', default: GENERAL_DRAFT, description: `写入稿件 ID，默认 general。已知平台适配器：${ADAPTERS}。自建站必须使用用户提供的具体目标 ID，不要自造别名。` },
        rev: { type: 'integer', minimum: 0, description: '普通写入必填，取 read 或上次 write 返回的所选稿件 rev。' },
        force: { type: 'boolean', description: '用户明确要求覆盖冲突时使用。' },
        create: { type: 'boolean', default: false, description: '仅用于创建尚不存在的平台稿；需要 sourceRev。' },
        sourceDraftId: { type: 'string', default: GENERAL_DRAFT, description: 'create=true 时复制的来源稿件。更新已有平台稿时，仅在作者明确按该来源重写时与 sourceRev 成对传入；普通平台修改省略。' },
        sourceRev: { type: 'integer', minimum: 0, description: 'create=true 必填；已有平台稿重新基于来源时与 sourceDraftId 成对必填。须匹配来源稿当前 rev。' },
        title: { type: 'string', description: '标题。' },
        coverText: { type: 'string', description: '封面文案。' },
        digest: { type: 'string', description: '公众号摘要，最多 120 字。' },
        article: { type: 'string', description: 'Markdown 正文。' },
        tags: { type: 'array', items: { type: 'string' }, description: '发布标签，小红书称话题。' },
        cover: { type: 'object', properties: { src: { type: 'string' }, caption: { type: 'string' } }, required: ['src'], description: '封面图与说明。' },
        images: { type: 'array', items: { type: 'object', properties: { src: { type: 'string' }, caption: { type: 'string' }, anchor: { type: 'string' } }, required: ['src'] }, description: '配图清单与正文锚点。' },
        intent: { type: 'object', description: '意图单。' },
        review: { type: 'object', description: '审读报告。写入时记录对应 contentRev。' },
        workflow: { type: 'object', properties: { pendingInputs: { type: 'array', items: { type: 'string' } } }, description: '真正待补的输入 pendingInputs；解决后写空数组。' },
        themeId: { type: 'string', description: '稿件模板 ID。' },
        accountName: { type: 'string', description: '稿件显示的账号名称。' },
      },
      required: ['workId'],
      anyOf: [{ required: ['rev'] }, { required: ['create', 'sourceRev'], properties: { create: { const: true } } }, { required: ['force'], properties: { force: { const: true } } }],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          written: { type: 'boolean' },
          created: { type: 'boolean' },
          workId: { type: 'string' },
          draftId: { type: 'string' },
          rev: { type: 'number' },
          contentRev: { type: 'number' },
          scheduleConsumed: { type: 'number' },
          receipt: { type: 'string' },
        },
        required: ['written', 'created', 'workId', 'draftId', 'rev', 'contentRev', 'scheduleConsumed'],
        additionalProperties: false,
      },
      render(_args, value) {
        return [{ type: 'text', text: `已${value.created ? '创建并' : ''}写回 ${value.draftId}，当前 rev ${value.rev}。` }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      if (typeof args.workId !== 'string' || !args.workId) throw invalid('workId 必须是作品 ID')
      if (args.draftId !== undefined && (typeof args.draftId !== 'string' || !args.draftId.trim())) throw invalid('draftId 必须是非空字符串')
      const draftId = args.draftId ?? GENERAL_DRAFT
      const create = args.create === true
      const targets = await readDispatchTargets()
      const state = await desk.store.read()
      if (draftId !== GENERAL_DRAFT) {
        const known = Object.hasOwn(BRIDGE_ADAPTERS, draftId) || isKnownDraftTarget(draftId, targets, state.knownSites)
        if (!known) throw invalid(`目标 ID 不属于内置适配器或当前连接：${draftId}`)
      }
      const hasField = WRITE_FIELDS.some(key => args[key] !== undefined)
      const hasSourceDraftId = args.sourceDraftId !== undefined
      const hasSourceRev = args.sourceRev !== undefined
      if (!hasField && !create) throw invalid('至少给一个要写回的字段')
      const hasRev = Number.isSafeInteger(args.rev) && args.rev >= 0
      if (create) {
        if (draftId === GENERAL_DRAFT) throw invalid('create 只能建立平台稿，请指定 draftId')
        if (!Number.isSafeInteger(args.sourceRev) || args.sourceRev < 0) throw invalid('create 需要有效的 sourceRev')
        if (args.sourceDraftId !== undefined && (typeof args.sourceDraftId !== 'string' || !args.sourceDraftId.trim())) throw invalid('sourceDraftId 必须是非空字符串')
      } else {
        if (hasSourceDraftId !== hasSourceRev) throw invalid('根据来源重写需要同时提供 sourceDraftId 和 sourceRev')
        if (hasSourceDraftId && (typeof args.sourceDraftId !== 'string' || !args.sourceDraftId.trim())) throw invalid('sourceDraftId 必须是非空字符串')
        if (hasSourceRev && (!Number.isSafeInteger(args.sourceRev) || args.sourceRev < 0)) throw invalid('sourceRev 必须是非负整数')
        if (!hasRev && (args.force !== true || args.rev !== undefined)) {
          throw invalid('需要有效的 rev。请先用 writing_desk_read 读取所选 draftId，带上返回的 rev 写回。')
        }
      }
      return desk.store.mutate('会话写回', draft => {
        const ops = []
        if (create) ops.push({ op: 'create_work_variant', id: args.workId, draftId, sourceDraftId: args.sourceDraftId ?? GENERAL_DRAFT, sourceRev: args.sourceRev })
        if (hasField) {
          const op = {
            op: 'write_work', id: args.workId, draftId,
            ...(create ? { rev: 0 } : hasRev ? { rev: args.rev } : {}),
            ...(!create && args.force === true ? { force: true } : {}),
            ...(!create && hasSourceRev ? { sourceDraftId: args.sourceDraftId, sourceRev: args.sourceRev } : {}),
          }
          for (const key of WRITE_FIELDS) if (args[key] !== undefined) op[key] = args[key]
          ops.push(op)
        }
        let receipt
        let scheduleConsumed = 0
        for (const op of ops) {
          const { receipts, errors, conflicts } = applyOps(draft, [op], { targets })
          if (conflicts.length) throw Object.assign(new Error(`${conflicts[0].message}。请重新用 writing_desk_read 读取并核对人工修改。`), { status: 409, rev: conflicts[0].rev })
          if (errors.length) throw new Error(errors[0])
          const row = receipts[0]
          receipt = row?.text ?? receipt
          if (typeof row?.scheduleConsumed === 'number') scheduleConsumed = row.scheduleConsumed
        }
        const current = draftOf(workOfId(draft, args.workId), draftId)
        return { written: true, created: create, workId: args.workId, draftId, rev: current.rev ?? 0, contentRev: current.contentRev ?? 0, scheduleConsumed, ...(receipt ? { receipt } : {}) }
      })
    },
  }
}
