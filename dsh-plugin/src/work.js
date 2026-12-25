import { BRIDGE_ADAPTERS } from './platforms.js'

const hasText = value => typeof value === 'string' && value.trim().length > 0
const uniqueIds = values => [...new Set(values.filter(value => typeof value === 'string' && value))]
const isObject = value => value && typeof value === 'object' && !Array.isArray(value)

const PUBLICATION_STATES = ['draft', 'published']
export const PUBLICATION_LABEL = { draft: '草稿', published: '已发布' }
export const GENERAL_DRAFT = 'general'

export const CONTENT_FIELDS = ['title', 'coverText', 'digest', 'article', 'tags', 'cover', 'images', 'intent', 'themeId', 'accountName']
export const CURRENT_FIELDS = [...CONTENT_FIELDS, 'review', 'workflow']
const CONTENT_DEFAULTS = { tags: [], digest: '' }

export function currentSnapshot(value) {
  if (!isObject(value)) return undefined
  const snapshot = { rev: value.rev }
  for (const field of [...CURRENT_FIELDS, 'draftId', 'contentRev', 'dispatchSequence']) {
    if (value[field] !== undefined) snapshot[field] = JSON.parse(JSON.stringify(value[field]))
  }
  return snapshot
}

export function draftOf(work, draftId = GENERAL_DRAFT) {
  if (draftId === GENERAL_DRAFT) return isObject(work?.current) ? work.current : null
  if (!Object.hasOwn(work?.variants ?? {}, draftId)) return null
  const current = work.variants[draftId]?.current
  return isObject(current) ? current : null
}

export function draftIds(work) {
  return [GENERAL_DRAFT, ...Object.keys(work?.variants ?? {}).filter(id => id !== GENERAL_DRAFT && draftOf(work, id))]
}

export function draftLabel(draftId, targets = []) {
  if (draftId === GENERAL_DRAFT) return '通用稿'
  const rows = Array.isArray(targets) ? targets : [...(targets?.platforms ?? []), ...(targets?.cms ?? [])]
  const target = rows.find(row => row?.id === draftId)
  return target?.label || target?.name || BRIDGE_ADAPTERS[draftId] || draftId
}

export function draftSessionIds(work, draftId = GENERAL_DRAFT) {
  if (!draftOf(work, draftId)) return []
  const own = draftId === GENERAL_DRAFT ? work?.draftSessionIds : work?.variants?.[draftId]?.sessionIds
  return uniqueIds([...(work?.sessionIds ?? []), ...(own ?? [])].reverse()).reverse()
}

export function allSessionIds(work) {
  return uniqueIds(draftIds(work).flatMap(draftId => draftSessionIds(work, draftId)))
}

export function draftStatus(work, draftId = GENERAL_DRAFT) {
  const current = draftOf(work, draftId)
  const source = draftId === GENERAL_DRAFT ? null : work?.variants?.[draftId]?.source
  const sourceCurrent = source ? draftOf(work, source.draftId) : null
  const hasIntent = Boolean(isObject(current?.intent))
  const hasReview = Boolean(isObject(current?.review))
  return {
    hasIntent,
    hasArticle: hasText(current?.article),
    hasReview,
    reviewStale: Boolean(hasReview && current.review.contentRev !== (current.contentRev ?? 0)),
    pendingInputs: (Array.isArray(current?.workflow?.pendingInputs) ? current.workflow.pendingInputs : [])
      .filter(value => hasText(value)).slice(0, 12).map(value => value.slice(0, 300)),
    sourceChanged: Boolean(source && (!sourceCurrent || (sourceCurrent.contentRev ?? 0) !== source.contentRev)),
  }
}

export function resolveDraftId(work, targetId) {
  return targetId !== GENERAL_DRAFT && draftOf(work, targetId) ? targetId : GENERAL_DRAFT
}

export function publishedEntries(work) {
  const entries = Object.entries(work?.publication?.targets ?? {})
    .map(([targetId, entry]) => ({ ...entry, targetId, legacy: !isObject(entry?.snapshot) }))
  if (isObject(work?.published)) {
    entries.push({ targetId: null, draftId: GENERAL_DRAFT, publishedAt: work.published.publishedAt, snapshot: work.published, legacy: true })
  }
  return entries
}

export function workHasText(work) {
  return draftIds(work).some(draftId => hasText(draftOf(work, draftId)?.article))
}

export function workLatestRev(work) {
  return draftIds(work).reduce((max, draftId) => Math.max(max, draftOf(work, draftId)?.rev ?? 0), 0)
}

export function workDistilled(work) {
  return typeof work?.distilledAt === 'string' && work.distilledAt.length > 0
}

export function isUntouchedEmptyWork(work, sourceItemIds, sourceCapsuleIds) {
  if (!work || work.archivedAt || work.published || workState(work) !== 'draft') return false
  if ((work.publication?.dispatches ?? []).length || allSessionIds(work).length || draftIds(work).length > 1) return false
  if (workHasText(work)) return false
  const current = work.current ?? {}
  if (current.cover || (current.images ?? []).length || current.intent || current.review || hasText(current.coverText)) return false
  if (draftStatus(work).pendingInputs.length) return false
  const same = (a, b) => [...a].sort().join('\u0000') === [...b].sort().join('\u0000')
  if (!same(work.sourceItemIds ?? [], sourceItemIds) || !same(work.sourceCapsuleIds ?? [], sourceCapsuleIds)) return false
  const expectedTitle = (work.sourceSnapshot ?? [])[0]?.title ?? ''
  return !hasText(current.title) || current.title === expectedTitle
}

export function workState(work) {
  if (Object.keys(work?.publication?.targets ?? {}).length || work?.published) return 'published'
  const status = work?.publication?.status
  if (status === undefined || status === null) return 'draft'
  return PUBLICATION_STATES.includes(status) ? status : 'published'
}

export function workTitle(work) {
  for (const draftId of draftIds(work)) {
    const title = draftOf(work, draftId)?.title
    if (hasText(title)) return title
  }
  return sourceTitle(work)
}

function sourceTitle(work) {
  const first = (work?.sourceSnapshot ?? [])[0]
  return hasText(first?.title) ? first.title : ''
}

export function worksOfItem(state, itemId) {
  return (state?.works ?? []).filter(work => (work.sourceItemIds ?? []).includes(itemId))
}

export function isUsed(state, itemId) {
  return worksOfItem(state, itemId).length > 0
}

export function isArchived(work, { autoArchive = true } = {}) {
  if (work?.archivedAt) return true
  if (workState(work) !== 'published') return false
  return typeof work?.publication?.autoArchived === 'boolean' ? work.publication.autoArchived : autoArchive
}

export function contentValue(field, value) {
  if (value !== undefined && value !== null) return value
  return Object.hasOwn(CONTENT_DEFAULTS, field) ? structuredClone(CONTENT_DEFAULTS[field]) : null
}

export function normalizeTags(value, { maxLength = 48, maxCount = 24 } = {}) {
  if (!Array.isArray(value)) return []
  return [...new Set(value
    .filter(tag => typeof tag === 'string')
    .map(tag => tag.trim().slice(0, maxLength))
    .filter(Boolean))].slice(0, maxCount)
}

function contentView(current) {
  return JSON.stringify(CONTENT_FIELDS.map(field => contentValue(field, current?.[field])))
}

export function hasUnpublishedChange(work, targetId) {
  if (targetId !== undefined) {
    const draftId = resolveDraftId(work, targetId)
    const current = draftOf(work, draftId)
    const published = work?.publication?.targets?.[targetId]
    if (!published?.snapshot) return draftId === GENERAL_DRAFT && hasText(current?.article)
    return (published.draftId ?? published.snapshot.draftId ?? GENERAL_DRAFT) !== draftId || contentView(current) !== contentView(published.snapshot)
  }
  if (Object.keys(work?.publication?.targets ?? {}).some(id => hasUnpublishedChange(work, id))) return true
  const entries = publishedEntries(work)
  return Boolean(work?.published && contentView(work.current) !== contentView(work.published))
}

export function workOfId(state, workId) {
  return (state?.works ?? []).find(work => work.id === workId) ?? null
}

export function makeWork({ id, sourceItemIds = [], sourceCapsuleIds = [], sourceSnapshot = [], current = {}, publication = { status: 'draft' }, sessionIds = [], draftSessionIds: sessions = [], variants = {}, createdAt, updatedAt = createdAt }) {
  return {
    id,
    sourceItemIds: [...sourceItemIds],
    sourceCapsuleIds: [...sourceCapsuleIds],
    sourceSnapshot: sourceSnapshot.map(row => ({ ...row })),
    current: { rev: 0, contentRev: 0, ...current },
    variants: JSON.parse(JSON.stringify(variants)),
    publication: { ...publication },
    sessionIds: [...sessionIds],
    draftSessionIds: [...sessions],
    createdAt,
    updatedAt,
  }
}

export function workDoc(work, draftId = GENERAL_DRAFT) {
  const current = draftOf(work, draftId)
  if (!current) return null
  const owner = draftId === GENERAL_DRAFT ? work : work.variants[draftId]
  return {
    ...current,
    draftId,
    title: draftId === GENERAL_DRAFT ? workTitle(work) : (current.title ?? ''),
    savedPath: owner?.savedPath,
    savedHashes: owner?.savedHashes,
    savedAt: owner?.savedAt,
    cliPath: owner?.cliPath,
  }
}
