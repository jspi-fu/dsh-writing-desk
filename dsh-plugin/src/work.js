const hasText = value => typeof value === 'string' && value.trim().length > 0

const PUBLICATION_STATES = ['draft', 'published']
export const PUBLICATION_LABEL = { draft: '草稿', published: '已发布' }

export const CURRENT_FIELDS = ['title', 'coverText', 'article', 'cover', 'images', 'intent', 'review', 'themeId', 'accountName']

export function currentSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const snapshot = { rev: value.rev }
  for (const field of CURRENT_FIELDS) if (value[field] !== undefined) snapshot[field] = value[field]
  return snapshot
}

export function workHasText(work) {
  return hasText(work?.current?.article)
}

export function workDistilled(work) {
  return typeof work?.distilledAt === 'string' && work.distilledAt.length > 0
}

export function isUntouchedEmptyWork(work, sourceItemIds, sourceCapsuleIds) {
  if (!work || work.archivedAt || work.published || workState(work) !== 'draft') return false
  if ((work.publication?.dispatches ?? []).length || (work.sessionIds ?? []).length) return false
  if (workHasText(work)) return false
  const current = work.current ?? {}
  if (current.cover || (current.images ?? []).length || current.intent || current.review || hasText(current.coverText)) return false
  const same = (a, b) => [...a].sort().join('\u0000') === [...b].sort().join('\u0000')
  if (!same(work.sourceItemIds ?? [], sourceItemIds) || !same(work.sourceCapsuleIds ?? [], sourceCapsuleIds)) return false
  const expectedTitle = (work.sourceSnapshot ?? [])[0]?.title ?? ''
  return !hasText(current.title) || current.title === expectedTitle
}

export function workState(work) {
  const status = work?.publication?.status
  if (status === undefined || status === null) return 'draft'
  return PUBLICATION_STATES.includes(status) ? status : 'published'
}

export function workTitle(work) {
  const own = work?.current?.title
  return hasText(own) ? own : sourceTitle(work)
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

export function hasUnpublishedChange(work) {
  const published = work?.published
  if (!published) return false
  const current = work.current ?? {}
  const view = fields => JSON.stringify(CURRENT_FIELDS.map(field => fields[field] ?? null))
  return view(current) !== view(published)
}

export function workOfId(state, workId) {
  return (state?.works ?? []).find(work => work.id === workId) ?? null
}

export function makeWork({ id, sourceItemIds = [], sourceCapsuleIds = [], sourceSnapshot = [], current = {}, publication = { status: 'draft' }, sessionIds = [], createdAt, updatedAt = createdAt }) {
  return {
    id,
    sourceItemIds: [...sourceItemIds],
    sourceCapsuleIds: [...sourceCapsuleIds],
    sourceSnapshot: sourceSnapshot.map(row => ({ ...row })),
    current: { rev: 0, ...current },
    publication: { ...publication },
    sessionIds: [...sessionIds],
    createdAt,
    updatedAt,
  }
}

export function workDoc(work) {
  return {
    ...(work?.current ?? {}),
    title: workTitle(work),
    savedPath: work?.savedPath,
    savedHashes: work?.savedHashes,
    savedAt: work?.savedAt,
    cliPath: work?.cliPath,
  }
}