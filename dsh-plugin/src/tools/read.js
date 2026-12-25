import { resolveProduceInput } from '../produce-input.js'
import { draftIds, draftLabel, draftOf, draftStatus, GENERAL_DRAFT, workOfId, workState, workTitle, worksOfItem } from '../work.js'
import { articlePage, bodyOptions, bodyPage, invalid, pageOptions, stringList } from './shared.js'
import { styleForPlatform, styleToVoice } from '../style.js'
import { readDispatchTargets } from '../targets.js'
import { limitsForTarget } from '../platforms.js'

function summarizeWork(work, draftId, page, state, targets) {
  const current = draftOf(work, draftId)
  const status = draftStatus(work, draftId)
  const snapshot = draftId === GENERAL_DRAFT ? null : work.variants?.[draftId]?.style
  const style = snapshot?.id
    ? (state.styles ?? []).find(row => row.id === snapshot.id) ?? { id: snapshot.id, name: snapshot.name ?? '', platforms: [] }
    : styleForPlatform(state, draftId)
  const variantSource = draftId === GENERAL_DRAFT ? null : work.variants?.[draftId]?.source
  const drafts = draftIds(work).map(id => ({
    draftId: id,
    label: draftLabel(id, targets),
    rev: draftOf(work, id)?.rev ?? 0,
    contentRev: draftOf(work, id)?.contentRev ?? 0,
    ...draftStatus(work, id),
  }))
  return {
    id: work.id,
    state: workState(work),
    draftId,
    label: draftLabel(draftId, targets),
    exists: Boolean(current),
    rev: current?.rev ?? null,
    contentRev: current?.contentRev ?? null,
    sourceItemIds: work.sourceItemIds ?? [],
    sourceCapsuleIds: work.sourceCapsuleIds ?? [],
    drafts,
    limits: limitsForTarget(draftId, targets),
    ...(variantSource ? {
      sourceDraftId: variantSource.draftId,
      source: {
        draftId: variantSource.draftId,
        sourceDraftId: variantSource.draftId,
        label: draftLabel(variantSource.draftId, targets),
        contentRev: variantSource.contentRev ?? 0,
        changed: status.sourceChanged,
      },
    } : {}),
    ...(style ? { style: { id: style.id, name: style.name, platforms: style.platforms ?? [], voice: styleToVoice(style) } } : {}),
    ...status,
    ...(current ? {
      title: current.title ?? '',
      coverText: current.coverText ?? '',
      digest: current.digest ?? '',
      tags: Array.isArray(current.tags) ? current.tags : [],
      existingDraft: articlePage(current.article, page),
      ...(current.cover ? { cover: current.cover } : {}),
      ...(Array.isArray(current.images) ? { images: current.images } : {}),
      ...(current.intent ? { intent: current.intent } : {}),
      ...(current.review ? { review: current.review } : {}),
      ...(current.workflow ? { workflow: current.workflow } : {}),
      ...(current.themeId ? { themeId: current.themeId } : {}),
      ...(current.accountName ? { accountName: current.accountName } : {}),
    } : {}),
  }
}

function summarizeItem(state, item, bodyOptionsValue) {
  const page = bodyPage(item.body, bodyOptionsValue)
  const works = worksOfItem(state, item.id).map(work => ({ id: work.id, title: workTitle(work), state: workState(work), rev: draftOf(work)?.rev ?? 0 }))
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    body: page.text,
    ...(page.truncated ? { bodyTruncated: true } : {}),
    bodyOffset: page.offset,
    bodyTotal: page.total,
    bodyNextOffset: page.nextOffset,
    tags: item.tags ?? [],
    ...(item.url ? { url: item.url } : {}),
    ...(item.source ? { source: item.source } : {}),
    ...(item.media ? { media: item.media } : {}),
    ...(works.length ? { works } : {}),
    ...(item.scheduledAt ? { scheduledAt: item.scheduledAt } : {}),
  }
}

export function readTool(desk) {
  return {
    name: 'writing_desk_read',
    description: '读取灵感、胶囊与作品的指定稿件。作品含全部稿件身份、独立修订号、创作状态、目标平台 limits、绑定文风 voice 与真实来源；灵感与作品正文默认返回预览，可分别用 fullBody/bodyOffset 与 fullArticle/articleOffset 分页取全文。',
    parameters: {
      type: 'object',
      properties: {
        itemIds: { type: 'array', items: { type: 'string' }, description: '灵感 ID。正文超长时有截断标记，可用 fullBody/bodyOffset 续读。' },
        capsuleIds: { type: 'array', items: { type: 'string' }, description: '展开胶囊成员，可与 itemIds 合用。' },
        workIds: { type: 'array', items: { type: 'string' }, description: '作品 ID。每个作品返回所选稿件与 drafts 列表。' },
        query: { type: 'string', description: '按标题、正文、标签检索灵感。' },
        draftId: { type: 'string', default: GENERAL_DRAFT, description: '所选稿件 ID，默认 general；不存在时 exists=false，不回退。' },
        fullArticle: { type: 'boolean', default: false, description: 'true 按 articleOffset/articleLimit 读取正文；false 读前 1200 字预览。' },
        articleOffset: { type: 'integer', minimum: 0, default: 0, description: '正文字符 offset，从 0 起；下一页使用 existingDraft.nextOffset。' },
        articleLimit: { type: 'integer', minimum: 1, maximum: 20000, default: 20000, description: '每页正文字符数，上限 20000。' },
        fullBody: { type: 'boolean', default: false, description: 'true 按 bodyOffset/bodyLimit 读取灵感正文；false 读前 4000 字预览。' },
        bodyOffset: { type: 'integer', minimum: 0, default: 0, description: '灵感正文字符 offset，从 0 起；下一页使用 bodyNextOffset。' },
        bodyLimit: { type: 'integer', minimum: 1, maximum: 20000, default: 20000, description: '每页灵感正文字符数，上限 20000。' },
      },
      required: [],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', description: '灵感及相关作品指针。body 默认前 4000 字预览；bodyTruncated 标记是否还有后文，bodyOffset/bodyTotal/bodyNextOffset 用于续页。' },
          capsules: { type: 'array', description: '胶囊及成员数。' },
          works: { type: 'array', description: '所选稿件的 draftId/label/exists/rev/contentRev、drafts 全列表、limits、style.voice、source.sourceDraftId、hasIntent/hasArticle/hasReview/reviewStale/pendingInputs/sourceChanged 与内容字段（含 tags/digest）。existingDraft 含 text/offset/total/truncated/nextOffset，nextOffset=null 表示已读完。' },
          total: { type: 'number', description: '本次返回的灵感数。' },
        },
        required: ['items', 'capsules', 'works', 'total'],
        additionalProperties: false,
      },
      render(_args, value) {
        return [{ type: 'text', text: `读到 ${value.total} 条灵感、${value.works.length} 篇作品。` }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      const page = pageOptions(args)
      const bodyPageArgs = bodyOptions(args)
      if (args.draftId !== undefined && (typeof args.draftId !== 'string' || !args.draftId.trim())) throw invalid('draftId 必须是非空字符串')
      const draftId = args.draftId ?? GENERAL_DRAFT
      const state = await desk.store.read()
      const targets = await readDispatchTargets()
      const itemIds = args.itemIds === undefined ? undefined : stringList(args.itemIds, 'itemIds')
      const capsuleIds = args.capsuleIds === undefined ? undefined : stringList(args.capsuleIds, 'capsuleIds')
      const workIds = args.workIds === undefined ? undefined : stringList(args.workIds, 'workIds')
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      if (!itemIds?.length && !capsuleIds?.length && !workIds?.length && !query) throw invalid('给 itemIds、capsuleIds、workIds 或 query 之一')
      const byId = new Map((state.items ?? []).map(row => [row.id, row]))
      let rows = []
      const capsules = []
      if (itemIds?.length || capsuleIds?.length) {
        const { sourceIds } = resolveProduceInput(state, { itemIds, capsuleIds })
        rows = sourceIds.map(id => byId.get(id)).filter(Boolean)
        for (const id of capsuleIds ?? []) {
          const capsule = (state.capsules ?? []).find(row => row.id === id)
          if (capsule) capsules.push({ id: capsule.id, name: capsule.name, memberCount: capsule.itemIds.length })
        }
      } else if (query) {
        const needle = query.toLowerCase()
        rows = (state.items ?? [])
          .filter(row => [row.title, row.body, ...(row.tags ?? [])].some(value => String(value ?? '').toLowerCase().includes(needle)))
          .slice(0, 12)
      }
      const items = rows.map(row => summarizeItem(state, row, bodyPageArgs))
      const works = (workIds ?? []).map(id => workOfId(state, id)).filter(Boolean).map(work => summarizeWork(work, draftId, page, state, targets))
      return { items, capsules, works, total: items.length }
    },
  }
}
