import { EN } from './en/index.js'
import { lang, t } from './i18n.js'
import { PLATFORMS } from '../src/platforms.js'
import { STYLE_CATEGORIES } from '../src/style-presets.js'
import { STATUS_LABEL } from '../src/state.js'

export { PLATFORMS, STATUS_LABEL, STYLE_CATEGORIES }

export const KIND_CATEGORY = { note: 'note', quote: 'note', image: 'file', video: 'file', web: 'link', file: 'file' }
export function categoryOf(item) {
  return KIND_CATEGORY[item?.kind] ?? 'note'
}

const IMAGE_EXT = /^(PNG|JPG|JPEG|WEBP|GIF|AVIF)$/
const VIDEO_EXT = /^(MP4|WEBM|MOV|MKV|M4V)$/

export function itemIcon(item) {
  if (item?.kind === 'image') return 'image'
  if (item?.kind === 'video') return 'film'
  const category = categoryOf(item)
  if (category === 'link') return 'link'
  if (category === 'note') return 'pen'
  const ext = fileExtOf(item)
  if (IMAGE_EXT.test(ext)) return 'image'
  if (VIDEO_EXT.test(ext)) return 'film'
  return 'folder'
}

export function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function dayKey(date) {
  const d = new Date(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function pad(n) {
  return String(n).padStart(2, '0')
}

export function fmtTime(iso) {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fmtDate(iso) {
  const d = new Date(iso)
  if (lang() === 'en') return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function fmtFullTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${dayKey(date)} ${fmtTime(date)}:${pad(date.getSeconds())}`
}

export function fmtWhen(iso) {
  if (!iso) return t('未排期')
  return `${fmtDate(iso)} ${fmtTime(iso)}`
}

export function relativeDay(iso, { now = new Date(), due = false } = {}) {
  const diff = Math.round((new Date(dayKey(iso)) - new Date(dayKey(now))) / 86400000)
  if (diff === 0 && due) return t('已到点')
  if (diff === 0) return t('今天')
  if (diff === 1) return t('明天')
  if (diff === 2) return t('后天')
  if (diff === -1) return t('昨天')
  if (diff < 0 && diff > -8) return t('{n}天前', { n: -diff })
  return fmtDate(iso)
}

export function toLocalInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function unit(n, zh) {
  if (lang() === 'en' && n === 1 && EN[`${zh}|1`] !== undefined) return EN[`${zh}|1`]
  return t(zh)
}

export function isIdea(item) {
  return !item.parentId && !item.imported
}

export function computeStreak(items, now = new Date()) {
  const days = new Set(items.filter(isIdea).map(i => dayKey(i.createdAt)))
  const cursor = new Date(now)
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (days.has(dayKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function posterOf(item) {
  if (!item.media) return null
  if (item.kind === 'file') return null
  return item.media.poster || (item.kind === 'video' ? null : item.media.src)
}

export function coverOf(item) {
  return item?.cover?.src || posterOf(item) || item?.media?.poster || null
}

export function fileOf(item) {
  return item?.media?.src ?? null
}

export function extOf(name) {
  const match = /\.([a-z0-9]{1,8})(?:\?|$)/i.exec(String(name ?? ''))
  return match ? match[1].toUpperCase() : ''
}

export function fileExtOf(item) {
  return extOf(item?.media?.src ?? '')
}

export function fileTitle(name) {
  return String(name || '').replace(/\.[^.]+$/, '') || String(name || '')
}

export function fileNameOf(item) {
  const fromSrc = String(item?.media?.src ?? '').split(/[\\/]/).pop().replace(/\?.*$/, '')
  return item?.media?.name || fromSrc || item?.title || ''
}

export function absoluteUrl(src) {
  try {
    const path = typeof src === 'string' && src.startsWith('writing-desk/') ? `/${src}` : src
    return new URL(path, window.location.origin).href
  } catch {
    return src
  }
}

export function capsuleMembers(capsule, items) {
  const byId = new Map(items.map(item => [item.id, item]))
  return capsule.itemIds.map(id => byId.get(id)).filter(Boolean)
}

export function textLength(text) {
  if (lang() !== 'en') return text.replace(/\s/g, '').length
  return (text.match(/[\u4e00-\u9fff]|[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []).length
}

