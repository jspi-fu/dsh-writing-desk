import { currentLang, platformName, tr } from './i18n.js'
import { KINDS, reduce, STATUS_LABEL, STATUSES } from './state.js'
import { BRIDGE_ADAPTERS, MAX_DISPATCH_TARGETS, PLATFORMS } from './platforms.js'
import { isKnownDraftTarget, isWritableDraftTarget } from './targets.js'
import { DEFAULT_STYLE_ID } from './style-presets.js'
import { isHttpUrl } from './url.js'
import { resolveProduceInput } from './produce-input.js'
import { styleForPlatform } from './style.js'
import { CONTENT_FIELDS, CURRENT_FIELDS, GENERAL_DRAFT, contentValue, currentSnapshot, draftOf, isUntouchedEmptyWork, makeWork, workHasText, workOfId, workTitle } from './work.js'
import { normalizeCrops } from '../client/cover-crop.js'

function statusLabel(status) {
  return tr(STATUS_LABEL[status] ?? String(status))
}

function targetName(id) {
  return platformName(BRIDGE_ADAPTERS[id] ?? id)
}

const ITEM_FIELDS = {
  title: 'text', body: 'longtext', kind: 'kind', url: 'url', source: 'text', tags: 'list', status: 'status', angleId: 'id',
  personaIds: 'list', parentId: 'id', rel: 'text', scheduledAt: 'date', platform: 'target', pinned: 'bool', media: 'media', cover: 'media', score: 'num',
  contentOrigin: 'origin',
  reminder: 'bool', remindedAt: 'date',
  via: 'text',
}
const CAPSULE_FIELDS = { name: 'text', itemIds: 'ids' }
const PERSON_FIELDS = { name: 'text', role: 'text', note: 'text', traits: 'list', tone: 'num' }
const ANGLE_FIELDS = { name: 'text', hook: 'text', prompt: 'text' }
const STYLE_FIELDS = { name: 'text', icon: 'text', color: 'text', summary: 'text', tone: 'text', sentences: 'text', opening: 'text', structure: 'text', logic: 'text', story: 'text', flow: 'text', words: 'list', avoid: 'list', samples: 'list', prose: 'list', platforms: 'stylePlatforms' }
const SKILL_FIELDS = { name: 'text', rule: 'text', status: 'text', origin: 'text', observation: 'text', evidence: 'text', support: 'num' }

function normalizeOrigin(value) {
  return value === 'distilled' ? 'distilled' : 'manual'
}

let counter = 0
export function newId(prefix = 'x') {
  counter += 1
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
}

function coerce(type, value) {
  switch (type) {
    case 'text': return typeof value === 'string' ? value.slice(0, 40000) : undefined
    case 'longtext': return typeof value === 'string' ? value.slice(0, 200000) : undefined
    case 'id': return value === null || typeof value === 'string' ? value : undefined
    case 'kind': return KINDS.includes(value) ? value : undefined
    case 'status': return STATUSES.includes(value) ? value : undefined
    case 'origin': return value === null || value === 'user' || value === 'ai' ? value : undefined
    case 'platform': return value === null || PLATFORMS.includes(value) ? value : undefined
    case 'target': return value === null || (typeof value === 'string' && /^[\w-]{1,80}$/.test(value)) ? value : undefined
    case 'stylePlatforms': return Array.isArray(value)
      ? [...new Set(value.filter(id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)).map(id => id.trim()))].slice(0, 80)
      : undefined
    case 'list': return Array.isArray(value) ? value.filter(v => typeof v === 'string').slice(0, 24) : undefined
    case 'tags': return Array.isArray(value)
      ? [...new Set(value.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim().slice(0, 48)))].slice(0, 24)
      : undefined
    case 'ids': return Array.isArray(value) ? value.filter(v => typeof v === 'string').slice(0, 200) : undefined
    case 'bool': return typeof value === 'boolean' ? value : undefined
    case 'num': return Number.isFinite(value) ? value : undefined
    case 'url': return value === null || value === '' ? null : isHttpUrl(value) ? value : undefined
    case 'date': return value === null ? null : typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined
    case 'media': {
      if (value === null) return null
      if (!value || typeof value.src !== 'string') return undefined
      const local = /^\/?writing-desk\/(assets|files)\/[\w.-]+$/.test(value.src)
      if (!local && !isHttpUrl(value.src)) return undefined
      const poster = typeof value.poster === 'string' && (/^\/?writing-desk\/(assets|files)\/[\w.-]+$/.test(value.poster) || isHttpUrl(value.poster)) ? value.poster : undefined
      const crops = normalizeCrops(value.crops) ?? undefined
      return { src: value.src, ...(poster ? { poster } : {}), ...(Number.isFinite(value.w) ? { w: value.w } : {}), ...(Number.isFinite(value.h) ? { h: value.h } : {}), ...(typeof value.name === 'string' ? { name: value.name.slice(0, 160) } : {}), ...(crops ? { crops } : {}) }
    }
    default: return undefined
  }
}

function pick(fields, input) {
  const out = {}
  for (const [key, type] of Object.entries(fields)) {
    if (input?.[key] === undefined) continue
    const value = coerce(type, input[key])
    if (value !== undefined) out[key] = value
  }
  return out
}

function findById(list, id) {
  const entry = list.find(row => row.id === id)
  if (!entry) throw new Error(tr('找不到对象：{id}', { id }))
  return entry
}

function bindStylePlatforms(state, styleId, platforms, reassign = false) {
  if (platforms === undefined) return
  const taken = (state.styles ?? []).filter(row => row.id !== styleId
    && (row.platforms ?? []).some(id => platforms.includes(id)))
  if (taken.length && !reassign) {
    const err = new Error(tr('这些平台已绑定在《{names}》上；确认改绑后再保存', { names: taken.map(row => row.name).join('、') }))
    err.status = 409
    throw err
  }
  if (!reassign) return
  for (const row of state.styles ?? []) {
    if (row.id === styleId) continue
    row.platforms = (row.platforms ?? []).filter(id => !platforms.includes(id))
  }
}

function short(text, n = 22) {
  const s = String(text || '').trim()
  return s.length > n ? `${s.slice(0, n)}…` : s
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function fmtWhen(iso) {
  if (!iso) return tr('未排期')
  const d = new Date(iso)
  const pad = v => String(v).padStart(2, '0')
  return `${fmtShort(iso)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fmtShort(iso) {
  const d = new Date(iso)
  return currentLang() === 'en' ? `${MONTHS_EN[d.getMonth()]} ${d.getDate()}` : `${d.getMonth() + 1}月${d.getDate()}日`
}

function capsuleIds(state, rawIds) {
  const ids = [...new Set(coerce('ids', rawIds) ?? [])]
  const known = new Set(state.items.map(row => row.id))
  const missing = ids.filter(id => !known.has(id))
  if (missing.length) throw new Error(tr('灵感 {ids} 不存在，收不进胶囊', { ids: missing.join('、') }))
  return ids
}

function defaultCapsuleName(state, itemIds) {
  const first = state.items.find(row => row.id === itemIds[0])
  const raw = String(first?.title || first?.body || '').trim()
  const clause = raw.split(/[。！？!?，,、：:；;\n]/)[0].trim()
  return short(clause || raw, 18) || tr('新胶囊')
}

function capsuleOf(state, itemId) {
  return (state.capsules ?? []).find(capsule => capsule.itemIds.includes(itemId)) ?? null
}

function capsuleRows(state, item) {
  const capsule = capsuleOf(state, item.id)
  return { capsule, rows: capsule ? state.items.filter(row => capsule.itemIds.includes(row.id)) : [item] }
}

function syncCapsuleStatus(state, item) {
  const capsule = capsuleOf(state, item.id)
  if (!capsule) return
  for (const row of state.items) if (row.id !== item.id && capsule.itemIds.includes(row.id)) row.status = item.status
}

function releaseCapsule(state, capsule) {
  state.capsules = (state.capsules ?? []).filter(row => row.id !== capsule.id)
}

function detachFromOtherCapsules(state, itemIds, keepId) {
  const moving = new Set(itemIds)
  for (const capsule of [...(state.capsules ?? [])]) {
    if (capsule.id === keepId || !capsule.itemIds.some(id => moving.has(id))) continue
    const remaining = capsule.itemIds.filter(id => !moving.has(id))
    if (remaining.length < 2) {
      capsule.itemIds = remaining
      releaseCapsule(state, capsule)
    } else {
      capsule.itemIds = remaining
    }
  }
}

function findWork(state, id) {
  const work = workOfId(state, id)
  if (!work) throw new Error(tr('找不到这篇作品：{id}', { id }))
  return work
}

function assertKnownDraftTarget(state, draftId, context) {
  if (!draftId || draftId === GENERAL_DRAFT) return
  if (!isKnownDraftTarget(draftId, context?.targets, state.knownSites)) {
    throw new Error(tr('未知的发布目标：{id}', { id: draftId }))
  }
}

function assertWritableDraftTarget(draftId, context) {
  if (!context?.targets) return
  if (!isWritableDraftTarget(draftId, context.targets)) {
    throw new Error(tr('目标未登录或未连接，不能新建平台稿：{id}', { id: draftId }))
  }
}

function workCurrentFields(op) {
  const fields = {}
  if (typeof op.title === 'string') fields.title = op.title.slice(0, 200)
  if (typeof op.coverText === 'string') fields.coverText = op.coverText.slice(0, 40)
  if (typeof op.digest === 'string') fields.digest = op.digest.slice(0, 120)
  if (op.tags !== undefined) {
    const tags = coerce('tags', op.tags)
    if (tags !== undefined) fields.tags = tags
  }
  if (typeof op.themeId === 'string') fields.themeId = op.themeId.slice(0, 40)
  if (typeof op.article === 'string') fields.article = op.article.slice(0, 200000)
  if (op.cover !== undefined) {
    const cover = coerce('media', op.cover)
    if (cover !== undefined) fields.cover = cover
  }
  if (op.images !== undefined) {
    fields.images = (Array.isArray(op.images) ? op.images : []).map(row => {
      const media = coerce('media', row)
      if (!media) return null
      return {
        ...media,
        ...(typeof row?.caption === 'string' ? { caption: row.caption.slice(0, 60) } : {}),
        ...(typeof row?.anchor === 'string' ? { anchor: row.anchor.slice(0, 60) } : {}),
        status: 'done',
      }
    }).filter(Boolean)
  }
  if (op.intent === null || (op.intent && typeof op.intent === 'object' && !Array.isArray(op.intent))) fields.intent = clone(op.intent)
  if (op.review === null || (op.review && typeof op.review === 'object' && !Array.isArray(op.review))) fields.review = clone(op.review)
  if (op.workflow && typeof op.workflow === 'object' && Array.isArray(op.workflow.pendingInputs)) {
    fields.workflow = { pendingInputs: [...new Set(op.workflow.pendingInputs.filter(value => typeof value === 'string' && value.trim()))] }
  }
  if (typeof op.accountName === 'string') fields.accountName = op.accountName.slice(0, 60)
  for (const key of Object.keys(fields)) if (!CURRENT_FIELDS.includes(key)) delete fields[key]
  return fields
}

function findDraft(work, draftId = GENERAL_DRAFT) {
  const current = draftOf(work, draftId)
  if (!current) throw new Error(tr('找不到这份稿件：{id}', { id: draftId }))
  return current
}

function assertWorkRev(work, op, { required = false } = {}) {
  const draftId = op.draftId ?? GENERAL_DRAFT
  const rev = findDraft(work, draftId).rev ?? 0
  if (required && !Number.isInteger(op.rev)) throw new Error(tr('稿件操作需要当前版本号'))
  const base = typeof op.rev === 'number' ? op.rev : rev
  if (base !== rev && (required || op.force !== true)) {
    throw Object.assign(new Error(tr('这篇作品在别处更新过（你手上是第 {base} 版，现在是第 {rev} 版）', { base, rev })), { status: 409, rev, draftId })
  }
}

function stampCurrent(work, draftId, fields, now) {
  const current = findDraft(work, draftId)
  const changed = CONTENT_FIELDS.some(field => Object.hasOwn(fields, field) && JSON.stringify(contentValue(field, current[field])) !== JSON.stringify(contentValue(field, fields[field])))
  const contentRev = (current.contentRev ?? 0) + (changed ? 1 : 0)
  const next = { ...current, ...fields, rev: (current.rev ?? 0) + 1, contentRev }
  if (fields.review) next.review = { ...fields.review, contentRev }
  if (draftId === GENERAL_DRAFT) work.current = next
  else {
    work.variants[draftId].current = next
    work.variants[draftId].updatedAt = now
  }
  work.updatedAt = now
}

function writeCurrent(state, op, now, receipt, { throwOnEmpty = false, recordStyle = false } = {}) {
  const work = findWork(state, op.id ?? op.workId)
  const draftId = op.draftId ?? GENERAL_DRAFT
  findDraft(work, draftId)
  const fields = workCurrentFields(op)
  if (!Object.keys(fields).length) {
    if (throwOnEmpty) throw new Error(tr('这次写回没有可写的内容'))
    return null
  }
  assertWorkRev(work, op)
  const hadText = workHasText(work)
  const writesContent = CONTENT_FIELDS.some(field => Object.hasOwn(fields, field))
  let source
  const hasSourceDraftId = op.sourceDraftId !== undefined
  const hasSourceRev = op.sourceRev !== undefined
  if (hasSourceDraftId !== hasSourceRev) throw new Error(tr('来源稿件和版本号需要同时提供'))
  if (hasSourceDraftId) {
    if (draftId === GENERAL_DRAFT) throw new Error(tr('通用稿不能设置平台稿来源'))
    if (!Number.isInteger(op.sourceRev)) throw new Error(tr('更新平台稿来源需要来源版本号'))
    const sourceDraftId = op.sourceDraftId ?? GENERAL_DRAFT
    if (sourceDraftId === draftId) throw new Error(tr('平台稿不能将自己设为来源稿'))
    source = findDraft(work, sourceDraftId)
    if (source.rev !== op.sourceRev) throw Object.assign(new Error(tr('来源稿在别处更新过，请重新读取后再写回')), { status: 409, rev: source.rev, draftId: sourceDraftId })
  }
  stampCurrent(work, draftId, fields, now)
  if (recordStyle && draftId !== GENERAL_DRAFT && writesContent) {
    const style = styleForPlatform(state, draftId)
    if (style) work.variants[draftId].style = { id: style.id, name: style.name }
  }
  if (source) work.variants[draftId].source = { draftId: op.sourceDraftId || GENERAL_DRAFT, contentRev: source.contentRev ?? 0 }
  const scheduleConsumed = !hadText && workHasText(work)
    ? consumeSchedule(state, work.sourceItemIds ?? [], work.sourceCapsuleIds ?? [], now)
    : 0
  const text = receipt(short(workTitle(work))) + (scheduleConsumed ? tr('；已消费 {n} 条排期', { n: scheduleConsumed }) : '')
  return { text, target: work.id, kind: 'work', draftId, scheduleConsumed }
}

function consumeSchedule(state, sourceIds, capsuleIds, now) {
  const ids = new Set(sourceIds)
  for (const capsuleId of capsuleIds ?? []) {
    const capsule = (state.capsules ?? []).find(row => row.id === capsuleId)
    for (const id of capsule?.itemIds ?? []) ids.add(id)
  }
  let consumed = 0
  for (const id of ids) {
    const row = state.items.find(item => item.id === id)
    if (row?.scheduledAt) {
      reduce(state, { type: 'unschedule', id, at: now })
      consumed += 1
    }
  }
  return consumed
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function stampPublished(work, now, autoArchive) {
  work.publication = {
    ...(work.publication ?? { status: 'draft' }),
    status: 'published',
    publishedAt: now,
    autoArchived: autoArchive !== false,
  }
}

function recordPublishedTarget(work, platform, snapshot, dispatch, now) {
  const hasReliableSnapshot = snapshot && typeof snapshot.article === 'string' && Number.isInteger(snapshot.rev)
  const sequence = Number.isSafeInteger(snapshot?.dispatchSequence) && snapshot.dispatchSequence > 0 ? snapshot.dispatchSequence : undefined
  const draftId = typeof snapshot?.draftId === 'string' && snapshot.draftId ? snapshot.draftId : undefined
  if (!hasReliableSnapshot) {
    const previous = work.publication.targets?.[platform]
    if (Number.isSafeInteger(previous?.dispatchSequence) && (sequence === undefined || sequence <= previous.dispatchSequence)) return
    if (previous && sequence === undefined) return
    work.publication.targets = {
      ...(work.publication.targets ?? {}),
      [platform]: { ...(draftId ? { draftId } : {}), ...(sequence !== undefined ? { dispatchSequence: sequence } : {}), publishedAt: now, ...(typeof dispatch.url === 'string' && dispatch.url ? { url: dispatch.url } : {}), legacy: true },
    }
    return
  }
  const frozen = currentSnapshot(snapshot)
  const hasSequence = frozen.dispatchSequence !== undefined
  if (hasSequence && (typeof frozen.draftId !== 'string' || !frozen.draftId)) return
  const frozenDraftId = typeof frozen.draftId === 'string' && frozen.draftId ? frozen.draftId : GENERAL_DRAFT
  const frozenSequence = Number.isSafeInteger(frozen.dispatchSequence) && frozen.dispatchSequence > 0 ? frozen.dispatchSequence : undefined
  const previous = work.publication.targets?.[platform]
  const previousSequence = previous?.dispatchSequence
  if (Number.isSafeInteger(previousSequence) && (frozenSequence === undefined || frozenSequence <= previousSequence)) return
  if (frozenSequence === undefined && previous) return
  frozen.draftId = frozenDraftId
  if (frozenSequence === undefined) delete frozen.dispatchSequence
  work.publication.targets = {
    ...(work.publication.targets ?? {}),
    [platform]: { draftId: frozenDraftId, ...(frozenSequence !== undefined ? { dispatchSequence: frozenSequence } : {}), rev: frozen.rev, publishedAt: now, snapshot: frozen },
  }
}

const handlers = {
  add_capsule(state, op, now) {
    const itemIds = capsuleIds(state, op.itemIds)
    if (itemIds.length < 2) throw new Error(tr('胶囊至少要收进两条灵感'))
    detachFromOtherCapsules(state, itemIds, null)
    const fields = pick(CAPSULE_FIELDS, op)
    const name = typeof fields.name === 'string' && fields.name.trim() ? fields.name.trim().slice(0, 60) : defaultCapsuleName(state, itemIds)
    const capsule = { id: newId('cap'), name, itemIds, createdAt: now }
    state.capsules.unshift(capsule)
    return { text: tr('把 {n} 条灵感收进胶囊《{name}》', { n: itemIds.length, name }), target: capsule.id, kind: 'capsule' }
  },
  update_capsule(state, op) {
    const capsule = findById(state.capsules ?? [], op.id)
    const fields = pick(CAPSULE_FIELDS, op)
    if (op.itemIds !== undefined) {
      const next = capsuleIds(state, op.itemIds)
      detachFromOtherCapsules(state, next.filter(id => !capsule.itemIds.includes(id)), capsule.id)
      capsule.itemIds = next
      if (next.length < 2) {
        const name = capsule.name
        releaseCapsule(state, capsule)
        return { text: tr('胶囊《{name}》成员不足两个，已自动解散', { name }), kind: 'capsule', target: op.id }
      }
    }
    if (typeof fields.name === 'string' && fields.name.trim()) capsule.name = fields.name.trim().slice(0, 60)
    return { text: tr('更新胶囊《{name}》', { name: capsule.name }), target: capsule.id, kind: 'capsule' }
  },
  delete_capsule(state, op) {
    const capsule = findById(state.capsules ?? [], op.id)
    releaseCapsule(state, capsule)
    return { text: tr('解散胶囊《{name}》，{n} 条灵感仍在', { name: capsule.name, n: capsule.itemIds.length }), kind: 'capsule' }
  },
  add_item(state, op, now) {
    const fields = pick(ITEM_FIELDS, op)
    const item = {
      id: newId('it'), kind: 'note', title: '', body: '', tags: [], status: 'idea', personaIds: [], createdAt: now, ...fields,
    }
    if (!item.title && !item.body && !item.media) throw new Error(tr('灵感内容为空'))
    if (!item.title) item.title = short(item.body, 28) || (item.media ? tr(item.kind === 'video' ? '{date}的视频' : '{date}的图片', { date: fmtShort(now) }) : '')
    const { status, scheduledAt } = item
    item.status = 'idea'
    state.items.unshift(item)
    if (scheduledAt) reduce(state, { type: 'schedule', id: item.id, scheduledAt, at: now })
    if (status && status !== 'idea') reduce(state, { type: 'setStatus', id: item.id, status, at: now })
    const capsule = op.capsuleId ? (state.capsules ?? []).find(row => row.id === op.capsuleId) : null
    if (capsule) {
      detachFromOtherCapsules(state, [item.id], capsule.id)
      capsule.itemIds = [...capsule.itemIds, item.id]
    }
    return capsule
      ? { text: tr('把《{title}》收进胶囊《{name}》', { title: short(item.title), name: capsule.name }), target: item.id, kind: 'item' }
      : { text: tr('记下灵感《{title}》', { title: short(item.title) }), target: item.id, kind: 'item' }
  },
  update_item(state, op, now) {
    const item = findById(state.items, op.id)
    const { status, scheduledAt, reminder, ...fields } = pick(ITEM_FIELDS, op)
    Object.assign(item, fields)
    if (fields.tags !== undefined) item.revision = (item.revision ?? 0) + 1
    const { capsule, rows } = capsuleRows(state, item)
    const prefs = { reminder }
    const prefKeys = Object.keys(prefs).filter(key => prefs[key] !== undefined)
    for (const row of rows) for (const key of prefKeys) row[key] = prefs[key]
    if (scheduledAt !== undefined) {
      for (const row of rows) reduce(state, scheduledAt ? { type: 'schedule', id: row.id, scheduledAt, at: now } : { type: 'unschedule', id: row.id, at: now })
    }
    if (status !== undefined) {
      for (const row of rows) reduce(state, { type: 'setStatus', id: row.id, status, at: now })
    }
    const names = [...Object.keys(fields), ...prefKeys, ...(status !== undefined ? ['status'] : []), ...(scheduledAt !== undefined ? ['scheduledAt'] : [])]
    if (!names.length) return null
    return capsule
      ? { text: tr('更新胶囊《{name}》', { name: capsule.name }), target: capsule.id, kind: 'capsule' }
      : { text: tr('更新《{title}》', { title: short(item.title) }), target: item.id, kind: 'item' }
  },
  delete_item(state, op) {
    const item = findById(state.items, op.id)
    state.items = state.items.filter(row => row.id !== op.id)
    for (const child of state.items) if (child.parentId === op.id) child.parentId = item.parentId ?? null
    detachFromOtherCapsules(state, [op.id], null)
    return { text: tr('删除《{title}》', { title: short(item.title) }) }
  },
  schedule_item(state, op, now) {
    const item = findById(state.items, op.id)
    const when = coerce('date', op.scheduledAt)
    if (when === undefined) throw new Error(tr('排期时间无效'))
    const platform = coerce('target', op.platform)
    const reminder = coerce('bool', op.reminder)
    const { capsule, rows } = capsuleRows(state, item)
    for (const row of rows) {
      if (platform !== undefined) row.platform = platform
      if (reminder !== undefined) row.reminder = reminder
      if (when && row.reminder === undefined) row.reminder = true
      reduce(state, when ? { type: 'schedule', id: row.id, scheduledAt: when, at: now } : { type: 'unschedule', id: row.id, at: now })
    }
    if (capsule) {
      const text = when
        ? tr('把胶囊《{name}》排到 {when}', { name: capsule.name, when: fmtWhen(when) }) + (platform ? ` · ${targetName(platform)}` : '')
        : tr('取消胶囊《{name}》的排期', { name: capsule.name })
      return { text, target: capsule.id, kind: 'capsule' }
    }
    return { text: when ? tr('把《{title}》排到 {when}', { title: short(item.title), when: fmtWhen(when) }) + (item.platform ? ` · ${targetName(item.platform)}` : '') : tr('取消《{title}》的排期', { title: short(item.title) }), target: item.id, kind: 'item' }
  },
  ack_reminder(state, op, now) {
    const item = findById(state.items, op.id)
    const { rows } = capsuleRows(state, item)
    for (const row of rows) row.remindedAt = now
    return null
  },
  unack_reminder(state, op) {
    const item = findById(state.items, op.id)
    const { rows } = capsuleRows(state, item)
    for (const row of rows) delete row.remindedAt
    return null
  },
  set_status(state, op, now) {
    const item = findById(state.items, op.id)
    const status = coerce('status', op.status)
    if (!status) throw new Error(tr('状态无效'))
    const { capsule, rows } = capsuleRows(state, item)
    for (const row of rows) reduce(state, { type: 'setStatus', id: row.id, status, at: now })
    return capsule
      ? { text: tr('胶囊《{name}》状态改为「{status}」', { name: capsule.name, status: statusLabel(status) }), target: capsule.id, kind: 'capsule' }
      : { text: tr('《{title}》状态改为「{status}」', { title: short(item.title), status: statusLabel(status) }), target: item.id, kind: 'item' }
  },
  publish_work(state, op, now, context) {
    const work = findWork(state, op.id ?? op.workId)
    const current = findDraft(work, op.draftId ?? GENERAL_DRAFT)
    if (!current.article?.trim()) throw new Error(tr('这份作品还没有正文，先写点内容再发布'))
    stampPublished(work, now, context.autoArchive)
    work.updatedAt = now
    return { text: tr('《{title}》已发布', { title: short(workTitle(work)) }), target: work.id, kind: 'work' }
  },
  record_work_dispatch(state, op, now, context) {
    const work = findWork(state, op.id ?? op.workId)
    const dispatch = op.dispatch ?? {}
    const platform = typeof dispatch.platform === 'string' ? dispatch.platform : ''
    if (!platform) throw new Error(tr('投递缺少平台'))
    const entry = {
      platform,
      ...(typeof op.operationId === 'string' && op.operationId.trim() ? { operationId: op.operationId } : {}),
      ...(typeof op.snapshot?.draftId === 'string' ? { draftId: op.snapshot.draftId } : {}),
      ...(Number.isSafeInteger(op.snapshot?.dispatchSequence) && op.snapshot.dispatchSequence > 0 ? { dispatchSequence: op.snapshot.dispatchSequence } : {}),
      ...(typeof dispatch.label === 'string' && dispatch.label.trim() ? { label: dispatch.label.trim().slice(0, 60) } : {}),
      ok: dispatch.ok === true,
      at: now,
      ...(typeof dispatch.url === 'string' && dispatch.url ? { url: dispatch.url } : {}),
      ...(dispatch.ok === true && typeof dispatch.warning === 'string' && dispatch.warning.trim() ? { warning: dispatch.warning.trim().slice(0, 200) } : {}),
      ...(dispatch.ok !== true && typeof dispatch.error === 'string' ? { error: dispatch.error.slice(0, 200) } : {}),
    }
    work.publication = { ...(work.publication ?? { status: 'draft' }) }
    work.publication.dispatches = [...(work.publication.dispatches ?? []).slice(1 - MAX_DISPATCH_TARGETS), entry]
    if (entry.ok) {
      stampPublished(work, now, context.autoArchive)
      recordPublishedTarget(work, platform, op.snapshot, dispatch, now)
    }
    work.updatedAt = now
    return null
  },
  archive_work(state, op, now) {
    const work = findWork(state, op.id ?? op.workId)
    if (work.archivedAt) return null
    work.archivedAt = now
    return { text: tr('归档作品《{title}》', { title: short(workTitle(work)) }), target: work.id, kind: 'work' }
  },
  update_work(state, op, now, context) {
    assertKnownDraftTarget(state, op.draftId, context)
    return writeCurrent(state, op, now, title => tr('修改《{title}》', { title }))
  },
  write_work(state, op, now, context) {
    assertKnownDraftTarget(state, op.draftId, context)
    return writeCurrent(state, op, now, title => tr('会话写回了《{title}》', { title }), { throwOnEmpty: true, recordStyle: true })
  },
  create_work_variant(state, op, now, context) {
    const work = findWork(state, op.id ?? op.workId)
    const draftId = typeof op.draftId === 'string' ? op.draftId.trim() : ''
    if (!/^[\w-]{1,80}$/.test(draftId) || draftId === GENERAL_DRAFT || ['__proto__', 'constructor', 'prototype'].includes(draftId)) throw new Error(tr('平台稿需要有效的稿件 ID'))
    assertKnownDraftTarget(state, draftId, context)
    assertWritableDraftTarget(draftId, context)
    if (Object.hasOwn(work.variants ?? {}, draftId)) throw new Error(tr('这份平台稿已经存在：{id}', { id: draftId }))
    const sourceDraftId = op.sourceDraftId ?? GENERAL_DRAFT
    const source = findDraft(work, sourceDraftId)
    if (!Number.isInteger(op.sourceRev)) throw new Error(tr('创建平台稿需要来源版本号'))
    if (op.sourceRev !== (source.rev ?? 0)) {
      throw Object.assign(new Error(tr('来源稿在别处更新过，请重新读取后创建平台稿')), { status: 409, rev: source.rev ?? 0, draftId: sourceDraftId })
    }
    const current = { rev: 0, contentRev: 0 }
    work.variants = {
      ...(work.variants ?? {}),
      [draftId]: { current, sessionIds: [], source: { draftId: sourceDraftId, contentRev: source.contentRev ?? 0 }, createdAt: now, updatedAt: now },
    }
    work.updatedAt = now
    return { text: tr('创建《{title}》的平台稿', { title: short(workTitle(work)) }), target: work.id, kind: 'work', draftId }
  },
  delete_work_variant(state, op, now) {
    const work = findWork(state, op.id ?? op.workId)
    const draftId = op.draftId ?? GENERAL_DRAFT
    if (draftId === GENERAL_DRAFT) throw new Error(tr('不能删除通用稿'))
    assertWorkRev(work, op, { required: true })
    delete work.variants[draftId]
    work.updatedAt = now
    return { text: tr('删除《{title}》的平台稿', { title: short(workTitle(work)) }), target: work.id, kind: 'work', draftId }
  },
  link_work_session(state, op) {
    const work = findWork(state, op.id ?? op.workId)
    const sessionId = typeof op.sessionId === 'string' ? op.sessionId : ''
    if (!sessionId) return null
    if (op.draftId === undefined) work.sessionIds = [...new Set([...(work.sessionIds ?? []), sessionId])]
    else {
      findDraft(work, op.draftId)
      if (op.draftId === GENERAL_DRAFT) work.draftSessionIds = [...new Set([...(work.draftSessionIds ?? []), sessionId])]
      else work.variants[op.draftId].sessionIds = [...new Set([...(work.variants[op.draftId].sessionIds ?? []), sessionId])]
    }
    return null
  },
  mark_work_distilled(state, op, now) {
    const work = findWork(state, op.id ?? op.workId)
    if (work.distilledAt) return null
    work.distilledAt = now
    return { text: tr('记下《{title}》已经提炼过', { title: short(workTitle(work)) }), target: work.id, kind: 'work' }
  },
  delete_work(state, op) {
    const work = findWork(state, op.id ?? op.workId)
    state.works = (state.works ?? []).filter(row => row.id !== work.id)
    return { text: tr('删除作品《{title}》', { title: short(workTitle(work)) }), target: work.id, kind: 'work' }
  },
  create_work(state, op, now) {
    const asked = (Array.isArray(op.itemIds) && op.itemIds.length > 0)
      || (Array.isArray(op.capsuleIds) && op.capsuleIds.length > 0)
    const { sourceIds } = asked ? resolveProduceInput(state, op) : { sourceIds: [] }
    if (asked && !sourceIds.length) throw new Error(tr('成稿需要至少一条灵感'))
    const capsuleIds = [...new Set(Array.isArray(op.capsuleIds) ? op.capsuleIds.filter(id => typeof id === 'string') : [])]
      .filter(id => (state.capsules ?? []).some(row => row.id === id))
    if (asked) {
      const reusable = (state.works ?? []).find(work => isUntouchedEmptyWork(work, sourceIds, capsuleIds))
      if (reusable) {
        const text = tr('继续编辑《{title}》', { title: short(workTitle(reusable) || tr('新作品')) })
        return { text, target: reusable.id, kind: 'work' }
      }
    }
    const first = state.items.find(row => row.id === sourceIds[0])
    const work = makeWork({
      id: newId('w'),
      sourceItemIds: sourceIds,
      sourceCapsuleIds: capsuleIds,
      sourceSnapshot: sourceIds.map(id => {
        const item = state.items.find(row => row.id === id)
        return { itemId: id, title: item?.title ?? '', kind: item?.kind ?? 'note' }
      }),
      current: { title: first?.title ?? '', coverText: '', article: '' },
      createdAt: now,
    })
    state.works = [work, ...(state.works ?? [])]
    const text = tr('开始成稿《{title}》', { title: short(workTitle(work) || tr('新作品')) })
    return { text, target: work.id, kind: 'work' }
  },
  rename_tag(state, op) {
    const from = String(op.from ?? '').trim()
    const to = String(op.to ?? '').trim()
    if (!from || !to) throw new Error(tr('标签名不能为空'))
    if (from === to) return null
    let changed = 0
    for (const item of state.items) {
      if (!(item.tags ?? []).includes(from)) continue
      item.tags = [...new Set(item.tags.map(tag => (tag === from ? to : tag)))]
      item.revision = (item.revision ?? 0) + 1
      changed += 1
    }
    return changed ? { text: tr('标签 #{from} 改名为 #{to}（{n} 条）', { from, to, n: changed }), kind: 'tag' } : null
  },
  delete_tag(state, op) {
    const tag = String(op.tag ?? '').trim()
    if (!tag) throw new Error(tr('标签名不能为空'))
    let changed = 0
    for (const item of state.items) {
      if (!(item.tags ?? []).includes(tag)) continue
      item.tags = item.tags.filter(row => row !== tag)
      item.revision = (item.revision ?? 0) + 1
      changed += 1
    }
    return { text: tr('删除了标签 #{tag}（{n} 条）', { tag, n: changed }), kind: 'tag' }
  },
  add_person(state, op, now) {
    const person = { id: newId('p'), name: '', role: tr('目标读者'), note: '', traits: [], tone: Math.floor(Math.random() * 6), createdAt: now, ...pick(PERSON_FIELDS, op) }
    if (!person.name) throw new Error(tr('人物需要名字'))
    state.people.push(person)
    return { text: tr('添加人物「{name}」', { name: person.name }), target: person.id, kind: 'person' }
  },
  update_person(state, op) {
    const person = findById(state.people, op.id)
    Object.assign(person, pick(PERSON_FIELDS, op))
    return { text: tr('更新人物「{name}」', { name: person.name }), target: person.id, kind: 'person' }
  },
  delete_person(state, op) {
    const person = findById(state.people, op.id)
    state.people = state.people.filter(row => row.id !== op.id)
    for (const item of state.items) item.personaIds = (item.personaIds || []).filter(id => id !== op.id)
    return { text: tr('删除人物「{name}」', { name: person.name }) }
  },
  add_angle(state, op, now) {
    const angle = { id: newId('a'), name: '', hook: '', prompt: '', createdAt: now, ...pick(ANGLE_FIELDS, op) }
    if (!angle.name) throw new Error(tr('角度需要名字'))
    state.angles.push(angle)
    return { text: tr('添加创作角度「{name}」', { name: angle.name }), target: angle.id, kind: 'angle' }
  },
  update_angle(state, op) {
    const angle = findById(state.angles, op.id)
    Object.assign(angle, pick(ANGLE_FIELDS, op))
    return { text: tr('更新创作角度「{name}」', { name: angle.name }), target: angle.id, kind: 'angle' }
  },
  delete_angle(state, op) {
    const angle = findById(state.angles, op.id)
    state.angles = state.angles.filter(row => row.id !== op.id)
    for (const item of state.items) if (item.angleId === op.id) item.angleId = null
    return { text: tr('删除创作角度「{name}」', { name: angle.name }) }
  },
  add_style(state, op, now) {
    const style = { id: newId('st'), createdAt: now, words: [], avoid: [], samples: [], platforms: [], ...pick(STYLE_FIELDS, op) }
    if (!style.name) throw new Error(tr('风格需要名字'))
    bindStylePlatforms(state, style.id, style.platforms, op.reassign === true)
    state.styles = [style, ...(state.styles ?? [])]
    return { text: tr('添加风格「{name}」', { name: style.name }), target: style.id, kind: 'style' }
  },
  update_style(state, op) {
    const style = findById(state.styles ?? [], op.id)
    const fields = pick(STYLE_FIELDS, op)
    bindStylePlatforms(state, style.id, fields.platforms, op.reassign === true)
    Object.assign(style, fields)
    return { text: tr('更新风格「{name}」', { name: style.name }) }
  },
  propose_style(state, op, now) {
    const style = op.styleId ? findById(state.styles ?? [], op.styleId) : null
    const fields = pick(STYLE_FIELDS, op)
    const id = style?.id ?? newId('st')
    const previous = state.styleProposals?.[id]
    const nextFields = { ...(previous?.fields ?? {}), ...fields }
    if (!style && !nextFields.name?.trim()) throw new Error(tr('风格需要名字'))
    if (!Object.keys(fields).length) throw new Error(tr('这次风格提案没有可写的内容'))
    state.styleProposals = {
      ...(state.styleProposals ?? {}),
      [id]: { ...(style ? { styleId: style.id } : {}), fields: nextFields, createdAt: previous?.createdAt ?? now, updatedAt: now },
    }
    return { text: tr('提出风格「{name}」的候选改动', { name: nextFields.name ?? style?.name }), target: id, kind: 'style', proposalId: id, styleId: style?.id ?? null, updated: Boolean(style), proposed: true, activated: false }
  },
  accept_style_proposal(state, op, now) {
    const proposal = Object.hasOwn(state.styleProposals ?? {}, op.id) ? state.styleProposals[op.id] : null
    if (!proposal) throw new Error(tr('找不到这份风格提案'))
    const fields = pick(STYLE_FIELDS, proposal.fields)
    const existing = proposal.styleId ? findById(state.styles ?? [], proposal.styleId) : null
    if (existing) {
      bindStylePlatforms(state, existing.id, fields.platforms, op.reassign === true)
      Object.assign(existing, fields)
    }
    else {
      if (!fields.name?.trim()) throw new Error(tr('风格需要名字'))
      bindStylePlatforms(state, op.id, fields.platforms, op.reassign === true)
      state.styles = [{ id: op.id, createdAt: now, words: [], avoid: [], samples: [], platforms: [], ...fields }, ...(state.styles ?? [])]
    }
    delete state.styleProposals[op.id]
    const styleId = existing?.id ?? op.id
    if (op.activate === true) state.activeStyleId = styleId
    return { text: tr('接受风格「{name}」的候选改动', { name: fields.name ?? existing?.name }), target: styleId, kind: 'style', styleId, updated: Boolean(existing), proposed: false, activated: op.activate === true }
  },
  delete_style_proposal(state, op) {
    if (!Object.hasOwn(state.styleProposals ?? {}, op.id)) return null
    delete state.styleProposals[op.id]
    return { text: tr('已丢弃风格提案'), target: op.id, kind: 'style' }
  },
  delete_style(state, op) {
    const style = findById(state.styles ?? [], op.id)
    state.styles = state.styles.filter(row => row.id !== op.id)
    for (const [id, proposal] of Object.entries(state.styleProposals ?? {})) if (id === op.id || proposal?.styleId === op.id) delete state.styleProposals[id]
    if (state.activeStyleId === op.id) {
      const fallback = state.styles.find(row => row.id === DEFAULT_STYLE_ID && row.id !== op.id) ?? state.styles[0]
      state.activeStyleId = fallback?.id ?? null
    }
    return { text: tr('删除风格「{name}」', { name: style.name }) }
  },
  set_site_icon(state, op) {
    const id = typeof op.siteId === 'string' ? op.siteId.trim() : ''
    if (!/^[\w-]{1,80}$/.test(id)) throw new Error(tr('站点 ID 无效'))
    if (!state.siteIcons || typeof state.siteIcons !== 'object' || Array.isArray(state.siteIcons)) state.siteIcons = {}
    const src = typeof op.src === 'string' && /^\/writing-desk\/files\/[\w.-]+$/.test(op.src) ? op.src : ''
    if (src) state.siteIcons[id] = src
    else delete state.siteIcons[id]
    return { text: src ? tr('更新站点图标') : tr('清除站点图标'), target: id, kind: 'site' }
  },
  set_style(state, op) {
    if (op.id === null) {
      state.activeStyleId = null
      return { text: tr('不再使用特定风格') }
    }
    const style = findById(state.styles ?? [], op.id)
    state.activeStyleId = style.id
    return { text: tr('默认文风已改为《{name}》，只影响通用稿与未绑定平台', { name: style.name }) }
  },
  add_skill(state, op, now) {
    const skill = { id: newId('s'), name: '', rule: '', status: 'proposed', origin: 'manual', observation: '', evidence: '', support: 0, createdAt: now, ...pick(SKILL_FIELDS, op) }
    if (!skill.name || !skill.rule) throw new Error(tr('Skill 需要名字和规则'))
    skill.origin = normalizeOrigin(skill.origin)
    state.skills.unshift(skill)
    return { text: tr('沉淀规则「{name}」', { name: skill.name }), target: skill.id, kind: 'skill' }
  },
  update_skill(state, op) {
    const skill = findById(state.skills, op.id)
    Object.assign(skill, pick(SKILL_FIELDS, op))
    skill.origin = normalizeOrigin(skill.origin)
    return { text: tr('更新规则「{name}」', { name: skill.name }), target: skill.id, kind: 'skill' }
  },
  set_skill_prose(state, op) {
    state.skillProse = coerce('list', op.prose) ?? []
  },
  delete_skill(state, op) {
    const skill = findById(state.skills, op.id)
    state.skills = state.skills.filter(row => row.id !== op.id)
    return { text: tr('删除规则「{name}」', { name: skill.name }) }
  },
  clear_samples(state) {
    const removedItemIds = new Set(state.items.filter(row => row.sample).map(row => row.id))
    const blockedCapsule = (state.capsules ?? []).find(capsule => !capsule.sample
      && capsule.itemIds.some(id => removedItemIds.has(id))
      && capsule.itemIds.filter(id => !removedItemIds.has(id)).length < 2)
    if (blockedCapsule) {
      throw new Error(tr('移除示例成员后，你的胶囊「{name}」将不足两名成员。请先调整或解散该胶囊；本次未改动任何数据。', { name: blockedCapsule.name }))
    }
    state.items = state.items.filter(row => !row.sample)
    state.people = state.people.filter(row => !row.sample)
    state.angles = state.angles.filter(row => !row.sample)
    state.skills = state.skills.filter(row => !row.sample)
    state.styles = (state.styles ?? []).filter(row => !row.sample)
    state.works = (state.works ?? []).filter(row => !row.sample)
    if (!state.styles.some(row => row.id === state.activeStyleId)) state.activeStyleId = null
    const ids = new Set(state.items.map(row => row.id))
    for (const row of state.items) if (row.parentId && !ids.has(row.parentId)) row.parentId = null
    const capsules = []
    for (const capsule of state.capsules ?? []) {
      if (capsule.sample) continue
      const itemIds = capsule.itemIds.filter(id => !removedItemIds.has(id))
      if (itemIds.length !== capsule.itemIds.length) capsule.itemIds = itemIds
      capsules.push(capsule)
    }
    state.capsules = capsules
    state.sampleCleared = true
    return { text: tr('已清空全部示例数据') }
  },
}

export function applyOps(state, ops, { autoArchive = true, targets = null } = {}) {
  const receipts = []
  const errors = []
  const conflicts = []
  const now = new Date().toISOString()
  for (const op of Array.isArray(ops) ? ops : []) {
    const handler = Object.hasOwn(handlers, op?.op) ? handlers[op.op] : undefined
    if (!handler) {
      errors.push(tr('不支持的操作：{op}', { op: String(op?.op) }))
      continue
    }
    try {
      const receipt = handler(state, op, now, { autoArchive, targets })
      if (receipt) receipts.push(receipt)
    } catch (err) {
      errors.push(err.message)
      if (err.status === 409) conflicts.push({ rev: err.rev ?? null, ...(err.draftId ? { draftId: err.draftId } : {}), message: err.message })
    }
  }
  return { receipts, errors, conflicts }
}
