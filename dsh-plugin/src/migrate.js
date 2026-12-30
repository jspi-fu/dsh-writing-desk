import { STATUSES } from './state.js'
import { PLATFORMS } from './platforms.js'
import { isHttpUrl } from './url.js'

const KIND = { image: 'image', video: 'video', web: 'web', note: 'note', quote: 'note' }
const PLATFORM_SET = new Set(PLATFORMS)
const LIMIT_TAGS = 24
const SELECTION = ['items', 'schedule']

function normalizeSelection(selection) {
  const picked = {}
  for (const key of SELECTION) picked[key] = selection?.[key] !== false
  return picked
}

const text = value => typeof value === 'string' ? value : ''
const iso = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null
const http = value => isHttpUrl(value) ? value : null
const list = value => Array.isArray(value) ? value.filter(row => typeof row === 'string' && row.trim()).map(row => row.trim()) : []

export function summarizeMediaDesk(raw) {
  const items = Array.isArray(raw?.items) ? raw.items : []
  const kinds = {}
  for (const item of items) {
    const kind = KIND[item?.kind] ?? 'note'
    kinds[kind] = (kinds[kind] ?? 0) + 1
  }
  return {
    total: items.length,
    kinds,
    samples: items.filter(item => item?.sample).length,
    media: items.filter(item => item?.media?.src).length,
    scheduled: items.filter(item => item?.scheduledAt).length,
    published: items.filter(item => item?.status === 'published').length,
    entries: {
      items: items.map((row, index) => ({
        key: String(index),
        name: text(row?.title).slice(0, 160),
        sample: row?.sample === true,
        media: Boolean(row?.media?.src),
        scheduled: Boolean(row?.scheduledAt),
        published: row?.status === 'published',
      })),
    },
  }
}

export function migrateMediaDesk(state, raw, { media = new Map(), now = new Date().toISOString(), selection, selectionIds, includeSamples = false } = {}) {
  const picked = normalizeSelection(selection)
  const pickedIds = selectionIds && typeof selectionIds === 'object' ? selectionIds : null
  const allowedItems = pickedIds && Array.isArray(pickedIds.items) ? new Set(pickedIds.items.map(String)) : null
  const itemRefs = picked.items && Array.isArray(raw?.items)
    ? raw.items.map((row, index) => ({ row, index })).filter(({ row, index }) => (includeSamples || row?.sample !== true) && (!allowedItems || allowedItems.has(String(index))))
    : []
  const scheduleKeys = pickedIds && Array.isArray(pickedIds.schedule) ? new Set(pickedIds.schedule.map(String)) : null
  if (!Array.isArray(state.items)) state.items = []
  const ids = new Set(state.items.map(row => row?.id))
  let added = 0
  let skipped = 0
  let missingMedia = 0
  for (const { row: source, index: sourceIndex } of itemRefs) {
    const id = `md-${text(source?.id).replace(/[^\w.-]/g, '') || `${added}-${sourceIndex}`}`
    if (ids.has(id)) { skipped += 1; continue }
    const mapped = source?.media?.src ? media.get(source.media.src) : null
    const poster = source?.media?.poster ? media.get(source.media.poster) : null
    if (source?.media?.src && !mapped) missingMedia += 1
    const kind = KIND[source?.kind] ?? 'note'
    const withSchedule = picked.schedule && (!scheduleKeys || scheduleKeys.has(String(sourceIndex)))
    state.items.push({
      id,
      kind,
      title: text(source?.title).slice(0, 500),
      body: text(source?.body).slice(0, 200000),
      tags: [...new Set(list(source?.tags))].slice(0, LIMIT_TAGS),
      status: withSchedule && STATUSES.includes(source?.status) ? source.status : 'idea',
      media: mapped ? { ...mapped, ...(poster?.src ? { poster: poster.src } : {}), ...(Number.isFinite(source.media?.w) ? { w: source.media.w } : {}), ...(Number.isFinite(source.media?.h) ? { h: source.media.h } : {}), ...(text(source.media?.name) ? { name: text(source.media.name).slice(0, 160) } : {}) } : null,
      url: http(source?.url),
      source: text(source?.source).slice(0, 500),
      createdAt: iso(source?.createdAt) ?? now,
      scheduledAt: withSchedule ? iso(source?.scheduledAt) : null,
      platform: withSchedule && PLATFORM_SET.has(source?.platform) ? source.platform : null,
      contentOrigin: 'user',
      sample: source?.sample === true,
    })
    ids.add(id)
    added += 1
  }
  state.migrations = { ...(state.migrations ?? {}), 'dsh-media-desk': now }
  state.items.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
  return { added, skipped, missingMedia }
}