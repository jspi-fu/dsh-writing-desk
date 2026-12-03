// 创作模式的 harness 工具(ADR 0006):读素材、写回产物、规则提案、风格卡。
// 成稿发生在 DSH 会话里,插件只提供数据与落库通道——本模块没有任何模型调用。
// 本模块是 Cordis 插件,只被 cordis.patch.yml 里 preset-writing 的 plugins 子项挂载:
// 注册落在该 preset 的 scope 层,其他模式看不到;绝不进全局 composition(工单 #55)。
// 所有写路径都走 ops/state 同一条链(applyOps + reducer),与会话外的 UI 操作同一份裁决。
// 参数与输出是 JSON Schema(dsh-tools ToolSchema/ToolOutputDefinition 的登记形态),
// 不经 defineTool(本包不依赖 dsh-tools,运行时全靠 ctx 服务鸭子类型)。

import { applyOps } from './ops.js'
import { resolveProduceInput } from './produce-input.js'
import { buildStyleMaterial, collectStyleReadings } from './style-material.js'
import { workHasText, workOfId, workState, workTitle, worksOfItem } from './work.js'

export const name = 'writing-desk-tools'

export const inject = ['tools', 'writingDesk']

const BODY_LIMIT = 4000
const ARTICLE_PREVIEW = 1200

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

function stringList(value, field) {
  if (!Array.isArray(value) || value.some(row => typeof row !== 'string')) {
    throw invalid(`${field} 必须是字符串数组`)
  }
  return value
}

const clip = (text, limit) => (typeof text === 'string' && text.length > limit ? { text: text.slice(0, limit), truncated: true } : { text: text ?? '', truncated: false })

/** 作品概要:write 能写的字段都给回当前值(正文只给预览),会话拿它取 rev、续跑意图单(ADR 0013/0014)。 */
function summarizeWork(work) {
  const current = work.current ?? {}
  const cover = current.cover
  return {
    id: work.id,
    state: workState(work),
    rev: current.rev ?? 0,
    sourceItemIds: work.sourceItemIds ?? [],
    ...(current.title ? { title: current.title } : {}),
    ...(current.coverText ? { coverText: current.coverText } : {}),
    ...(current.article ? { existingDraft: clip(current.article, ARTICLE_PREVIEW) } : {}),
    ...(cover?.src ? { cover: { src: cover.src, ...(cover.caption ? { caption: cover.caption } : {}) } } : {}),
    ...(Array.isArray(current.images) && current.images.length
      ? { images: current.images.filter(row => row?.src).map(row => ({ src: row.src, ...(row.caption ? { caption: row.caption } : {}), ...(row.anchor ? { anchor: row.anchor } : {}) })) }
      : {}),
    ...(current.intent ? { intent: current.intent } : {}),
    ...(current.review ? { review: current.review } : {}),
  }
}

function summarizeItem(state, item) {
  const body = clip(item.body, BODY_LIMIT)
  // 素材已用后正文在作品上(ADR 0013):这里只给指针,会话要写回就按 works[].id + rev 调 write
  const works = worksOfItem(state, item.id).map(work => ({ id: work.id, title: workTitle(work), state: workState(work), rev: work.current?.rev ?? 0 }))
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    body: body.text,
    ...(body.truncated ? { bodyTruncated: true } : {}),
    tags: item.tags ?? [],
    ...(item.url ? { url: item.url } : {}),
    ...(item.source ? { source: item.source } : {}),
    ...(item.media ? { media: item.media } : {}),
    ...(works.length ? { works } : {}),
    ...(item.scheduledAt ? { scheduledAt: item.scheduledAt } : {}),
  }
}

/** 读素材:按 ID 取全文,或按一句话找相关灵感。输出有界,正文超长带截断标记。 */
function readTool(desk) {
  return {
    name: 'writing_desk_read',
    description: '读图文创作台里的灵感、胶囊与作品:成稿前用它取素材全文;写回前再用一次确认当前版本(rev)。'
      + '给 itemIds / capsuleIds 取素材全文;给 workIds 取作品当前稿概要;给 query 按标题、正文与标签找相关灵感(返回摘要)。',
    parameters: {
      type: 'object',
      properties: {
        itemIds: { type: 'array', items: { type: 'string' }, description: '要读全文的灵感 ID,一或多个。' },
        capsuleIds: { type: 'array', items: { type: 'string' }, description: '要展开的胶囊 ID,按给定顺序展开成员灵感,可与 itemIds 混用。' },
        workIds: { type: 'array', items: { type: 'string' }, description: '要读当前稿的作品 ID,一或多个;写回前用它拿 rev。' },
        query: { type: 'string', description: '按标题、正文与标签找相关灵感;与其他 ID 参数二选一。' },
      },
      required: [],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', description: '灵感列表:ID、标题、正文(超长截断)、标签;已用于成稿的带 works 指针(id、状态、rev、标题)。' },
          capsules: { type: 'array', description: '胶囊列表与成员数。' },
          works: { type: 'array', description: '作品当前稿概要:ID、状态、rev、标题、封面文案、正文预览、意图单、审读报告;写回工具可写的字段当前值。' },
          total: { type: 'number', description: '命中的灵感总数。' },
        },
        required: ['items', 'capsules', 'works', 'total'],
        additionalProperties: false,
      },
      render(_args, value) {
        const names = value.items.map(row => `《${row.title}》`).join('、') || '无'
        return [{ type: 'text', text: `读到 ${value.total} 条灵感、${value.works.length} 篇作品:${names}` }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      const state = await desk.store.read()
      const itemIds = args.itemIds === undefined ? undefined : stringList(args.itemIds, 'itemIds')
      const capsuleIds = args.capsuleIds === undefined ? undefined : stringList(args.capsuleIds, 'capsuleIds')
      const workIds = args.workIds === undefined ? undefined : stringList(args.workIds, 'workIds')
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      if (!itemIds?.length && !capsuleIds?.length && !workIds?.length && !query) throw invalid('给 itemIds、capsuleIds、workIds 或 query 之一')
      const byId = new Map(state.items.map(row => [row.id, row]))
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
        rows = state.items
          .filter(row => [row.title, row.body, ...(row.tags ?? [])].some(v => String(v ?? '').toLowerCase().includes(needle)))
          .slice(0, 12)
      }
      const items = rows.map(row => summarizeItem(state, row))
      const works = (workIds ?? []).map(id => workOfId(state, id)).filter(Boolean).map(summarizeWork)
      return { items, capsules, works, total: items.length }
    },
  }
}

/** 写回:分阶段粗粒度、按字段落回;rev 基线不符即拦下暂存,绝不静默覆盖人工修改。 */
function writeTool(desk) {
  return {
    name: 'writing_desk_write',
    description: '把成稿写回图文创作台的作品:标题、正文、封面文案、封面图、配图、意图单、审读报告,按字段一次写回一个阶段。'
      + '每次写回都要带上 writing_desk_read({ workIds }) 读到的 rev，或上次写回返回的 rev（初稿也要带 0）。基线不符时先重读、核对人工修改；只有用户明确要求覆盖才用 force。',
    parameters: {
      type: 'object',
      properties: {
        workId: { type: 'string', description: '作品 ID(writing_desk_read 的 works[].id)。' },
        rev: { type: 'integer', minimum: 0, description: '普通写回必填：读到的作品 rev 或上次写回的 rev。' },
        force: { type: 'boolean', description: '只在用户明确说覆盖他的修改时才置 true。' },
        title: { type: 'string', description: '成稿大标题。' },
        coverText: { type: 'string', description: '封面大字,建议不超过 12 字。' },
        article: { type: 'string', description: '图文正文(Markdown,## 小标题分节便于配图锚定)。' },
        cover: { type: 'object', properties: { src: { type: 'string' }, caption: { type: 'string' } }, required: ['src'], description: '封面首图,src 为工作台 files 相对路径。' },
        images: { type: 'array', items: { type: 'object', properties: { src: { type: 'string' }, caption: { type: 'string' }, anchor: { type: 'string' } }, required: ['src'] }, description: '配图清单,anchor 填对应的小标题文字。' },
        intent: { type: 'object', description: '意图单:purpose/audience/judgment/mustKeep/boundary/evidence/platform/notDo 与 status(confirmed 表示用户已确认)。' },
        review: { type: 'object', description: '审读报告:findings 数组,每条含 axis(standards|intent)、severity(P0|P1|P2)、location、quote、suggestion;只报告不改稿。' },
      },
      required: ['workId'],
      anyOf: [{ required: ['rev'] }, { required: ['force'], properties: { force: { const: true } } }],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          written: { type: 'boolean' },
          workId: { type: 'string' },
          rev: { type: 'number', description: '写回后的版本号;下次写回带上它。' },
        },
        required: ['written', 'workId', 'rev'],
        additionalProperties: false,
      },
      render(_args, value) {
        return [{ type: 'text', text: value.written ? `已写回作品,当前 rev ${value.rev};在作品编辑器里可见。` : '没有写回任何字段。' }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      if (typeof args.workId !== 'string' || !args.workId) throw invalid('workId 必须是作品 ID')
      const hasField = ['title', 'coverText', 'article', 'cover', 'images', 'intent', 'review'].some(key => args[key] !== undefined)
      if (!hasField) throw invalid('至少给一个要写回的字段')
      const op = { op: 'write_work', id: args.workId }
      for (const key of ['title', 'coverText', 'article', 'cover', 'images', 'intent', 'review']) {
        if (args[key] !== undefined) op[key] = args[key]
      }
      const hasRev = Number.isSafeInteger(args.rev) && args.rev >= 0
      if (!hasRev && (args.force !== true || args.rev !== undefined)) {
        throw invalid('需要有效的 rev。请先用 writing_desk_read({ workIds }) 读取作品，核对当前稿后带上 works[0].rev 写回。')
      }
      if (hasRev) op.rev = args.rev
      if (args.force === true) op.force = true
      return desk.store.mutate('会话写回', draft => {
        const { receipts, errors, conflicts } = applyOps(draft, [op])
        if (conflicts.length) {
          const { message, rev } = conflicts[0]
          throw Object.assign(new Error(`${message}。请重新用 writing_desk_read 读取并核对人工修改。`), { status: 409, rev })
        }
        if (errors.length) throw new Error(errors[0])
        return { written: true, workId: args.workId, rev: workOfId(draft, args.workId).current.rev, receipt: receipts[0]?.text }
      })
    },
  }
}

/** 规则提案:以 proposed 落库,风格页人工启用后才进入 rules skill。观察先于规则,证据只进账本。 */
function addRuleTool(desk) {
  return {
    name: 'writing_desk_add_rule',
    description: '把从作品原文里反复观察到的写作规则提案存进图文创作台,等用户在风格页确认后生效。先写一句观察(你在哪几篇里反复出现什么现象),再写规则句;每条至少两处原文出处。提案只是提议,用、改、退由用户决定。不用于事实修正——事实问题直接告诉用户。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '规则短名,不超过 20 字。' },
        rule: { type: 'string', description: '规则正文:用祈使句写「以后每篇……」,具体到能照着做。' },
        observation: { type: 'string', description: '一句话观察:你在哪几篇里反复出现了什么现象,例如「你在 4 篇里都以让步句开头」。观察比断言更容易被用户核实,也允许被用户否掉。' },
        evidence: { type: 'string', description: '至少两处原文出处:每处写清作品名、位置(发布稿/创作对话/发布后改动)并原样摘录那句原文。图片行与链接不算证据。' },
        support: { type: 'number', minimum: 0, description: '这个特征出现在几篇样本里;只作工作台内部的排序,不给用户看。' },
      },
      required: ['name', 'rule'],
    },
    output: {
      schema: {
        type: 'object',
        properties: { proposed: { type: 'boolean' } },
        required: ['proposed'],
        additionalProperties: false,
      },
      render() {
        return [{ type: 'text', text: '规则提案已存好,等用户在风格页确认后生效。' }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object') throw invalid('参数必须是对象')
      if (typeof args.name !== 'string' || !args.name.trim() || typeof args.rule !== 'string' || !args.rule.trim()) throw invalid('规则需要名字和正文')
      const fields = { op: 'add_skill', name: args.name.slice(0, 20), rule: args.rule.slice(0, 500), origin: 'distilled', status: 'proposed' }
      if (typeof args.observation === 'string') fields.observation = args.observation.slice(0, 200)
      if (typeof args.evidence === 'string') fields.evidence = args.evidence.slice(0, 1000)
      // support 只做排序:夹成非负整数,别让负数或小数混进账本
      if (typeof args.support === 'number' && Number.isFinite(args.support)) {
        fields.support = Math.max(0, Math.floor(args.support))
      }
      await desk.store.mutate('会话提议规则', (draft) => {
        const { errors } = applyOps(draft, [fields])
        if (errors.length) throw new Error(errors[0])
        return draft
      })
      return { proposed: true }
    },
  }
}

/**
 * 风格卡写回:提炼后的落点。给 styleId 就是在这张卡上迭代(ADR 0029),
 * 不给就是新建一张;两种都只写本次材料能支撑的字段。
 */
function addStyleTool(desk) {
  return {
    name: 'writing_desk_add_style',
    description: '把提炼出的个人风格卡写进图文创作台。默认设为当前风格；从作品学习候选时把 activate 设为 false,只写入候选卡。'
      + '消息里有 [风格卡] 签(带 st- 开头的 ID)时传 styleId,在这张卡上就地迭代:只写有证据的字段,不另建一张。字段都从原文观察得来,不泛泛而谈。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '风格名,不超过 20 字。迭代时不传就沿用卡上原来的名字。' },
        summary: { type: 'string', description: '一句话概括。' },
        tone: { type: 'string', description: '语气和态度。' },
        sentences: { type: 'string', description: '句式和断句。' },
        opening: { type: 'string', description: '通常怎么开头。' },
        structure: { type: 'string', description: '内容怎么组织。' },
        logic: { type: 'string', description: '看问题的逻辑。' },
        story: { type: 'string', description: '讲故事和举例子方式。' },
        flow: { type: 'string', description: '句段衔接方式。' },
        words: { type: 'array', items: { type: 'string' }, description: '常用词、口头禅,最多 8 个。' },
        avoid: { type: 'array', items: { type: 'string' }, description: '这位作者绝不会写的东西,最多 5 个。' },
        samples: { type: 'array', items: { type: 'string' }, description: '原样摘录的代表句,最多 6 句。' },
        styleId: { type: 'string', description: '已有风格卡 ID([风格卡] 签括号里那个 st- 开头的字符串)。给了就更新这张卡,不新建。' },
        activate: { type: 'boolean', description: '新建时默认 true,写完设为当前风格；从作品学习候选时传 false,只放候选卡,不替用户切换。迭代时默认 false。' },
      },
      required: [],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          styleId: { type: 'string' },
          updated: { type: 'boolean', description: 'true 表示这是在一张已有卡上迭代,没有新建。' },
          activated: { type: 'boolean', description: 'true 表示这次把它设成了当前风格。' },
        },
        required: ['styleId', 'updated', 'activated'],
        additionalProperties: false,
      },
      render(_args, value) {
        return [{ type: 'text', text: value.updated
          ? (value.activated ? '风格卡已就地迭代,并设为当前风格。' : '风格卡已就地迭代:只改了本次有证据的字段,当前风格没动。')
          : (value.activated ? '风格卡已存好并设为当前风格,之后每次成稿都会带上。' : '候选风格卡已写入,没有切换当前风格;等用户确认后再自己启用。') }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object') throw invalid('参数必须是对象')
      const styleId = typeof args.styleId === 'string' ? args.styleId.trim() : ''
      const state = await desk.store.read()
      const existing = styleId ? (state.styles ?? []).find(row => row.id === styleId) : null
      if (styleId && !existing) throw invalid(`找不到风格卡 ${styleId}`)
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 20) : ''
      if (!existing && !name) throw invalid('风格需要名字')
      // 迭代时默认不动当前风格:用户只是让这张卡更准,不是要切过去。
      const activate = args.activate === undefined ? !existing : args.activate === true
      const fields = existing ? { op: 'update_style', id: existing.id } : { op: 'add_style', name, source: '创作会话' }
      if (existing && name) fields.name = name
      for (const key of ['summary', 'tone', 'sentences', 'opening', 'structure', 'logic', 'story', 'flow']) {
        if (typeof args[key] === 'string') fields[key] = args[key].slice(0, 200)
      }
      for (const key of ['words', 'avoid', 'samples']) {
        if (Array.isArray(args[key])) fields[key] = args[key].filter(row => typeof row === 'string').slice(0, 8)
      }
      let written = null
      await desk.store.mutate(existing ? '会话迭代风格卡' : '会话提炼风格', (draft) => {
        const { receipts, errors } = applyOps(draft, [fields])
        if (errors.length) throw new Error(errors[0])
        written = receipts[0]?.target ?? (existing ? existing.id : null)
        if (written && activate) {
          const { errors: more } = applyOps(draft, [{ op: 'set_style', id: written }])
          if (more.length) throw new Error(more[0])
        }
        return draft
      })
      return { styleId: written ?? '', updated: Boolean(existing), activated: Boolean(written && activate) }
    },
  }
}

/** 读风格提炼材料:按作品现读创作对话与发布稿;材料预算与缺失标注都留在宿主这一侧。 */
function styleMaterialTool(desk, sessionQueryOf) {
  return {
    name: 'writing_desk_style_material',
    description: '取提炼腔调用的材料:按作品 ID 现读每篇的发布稿、发布后的人工改动与创作对话,并说明哪几篇没有读到对话。'
      + '提炼风格前先用它取材料;workIds 取自消息里 [作品] 引用签括号中的 ID。',
    parameters: {
      type: 'object',
      properties: {
        workIds: { type: 'array', items: { type: 'string' }, description: '要取材料的作品 ID,一或多个,最多 6 篇。' },
      },
      required: ['workIds'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          material: { type: 'string', description: '材料正文:现有风格与规则、每篇作品的发布稿/人工改动/创作对话,包在 <material> 里。' },
          missing: { type: 'array', description: '只读到发布稿的作品:标题与原因。' },
        },
        required: ['material', 'missing'],
        additionalProperties: false,
      },
      render(_args, value) {
        const names = value.missing.map(row => `《${row.title}》`).join('、')
        return [{ type: 'text', text: names ? `材料已备好;${names}只读到发布稿,别当作读过对话。` : '材料已备好:每篇都有创作对话。' }]
      },
    },
    async execute(args) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalid('参数必须是对象')
      const workIds = [...new Set(stringList(args.workIds ?? [], 'workIds'))].slice(0, 6)
      if (!workIds.length) throw invalid('workIds 至少给一个')
      const state = await desk.store.read()
      const works = workIds.map(id => workOfId(state, id)).filter(Boolean)
      if (works.length !== workIds.length) throw invalid('这些作品不在工作台里')
      if (works.some(work => !workHasText(work))) throw invalid('所选作品还没有正文')
      const readings = await collectStyleReadings(works, sessionQueryOf())
      const { material, missing } = buildStyleMaterial(state, works, readings)
      // 材料读进会话就是「提炼过」的那一刻(ADR 0029):标记与材料同一笔成功,读失败不标,
      // 勾选列表据此把这几篇移出新样本;要重读得在「已提炼」里手动展开。
      // 这不是用户的编辑:不占撤销位,免得 Ctrl+Z 把「读过」这条事实撤销掉。
      await desk.store.mutate('登记提炼过的作品', (draft) => {
        applyOps(draft, works.map(work => ({ op: 'mark_work_distilled', id: work.id })))
        return draft
      }, { undoable: false })
      return { material, missing: missing.map(row => ({ title: row.title, reason: row.reason })) }
    },
  }
}

/** 注册进挂载 scope(preset 层)的工具注册表。 */
export function apply(ctx) {
  const desk = ctx.get('writingDesk')
  if (!desk) throw new Error('writingDesk 服务不可用:创作模式工具需要宿主工作台提供 Store')
  ctx.tools.register(readTool(desk))
  ctx.tools.register(writeTool(desk))
  ctx.tools.register(addRuleTool(desk))
  ctx.tools.register(addStyleTool(desk))
  ctx.tools.register(styleMaterialTool(desk, () => (typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined)))
}
