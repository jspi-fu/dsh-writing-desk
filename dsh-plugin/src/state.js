export const EVENTS = ['schedule', 'unschedule', 'setStatus']

export const STATUSES = ['idea', 'outline', 'draft', 'ready', 'published']

export const STATUS_LABEL = { idea: '灵感', outline: '大纲', draft: '草稿', ready: '待发布', published: '已发布' }

export const KINDS = ['image', 'video', 'web', 'quote', 'note', 'file']

export function isScheduled(item) {
  return Boolean(item.scheduledAt)
}

export function reminderDue(item, now = new Date()) {
  if (!isScheduled(item)) return false
  if (item.reminder === false) return false
  const at = Date.parse(item.scheduledAt)
  if (Number.isNaN(at) || at > now.getTime()) return false
  const ack = item.remindedAt ? Date.parse(item.remindedAt) : Number.NaN
  return !(ack >= at)
}

export function awaitingSchedule(state, item) {
  if (item.parentId || isScheduled(item)) return false
  return !(state?.works ?? []).some(work => (work.sourceItemIds ?? []).includes(item.id))
}

function heal(item) {
  if (item.scheduledAt) {
    if (['draft', 'ready'].includes(item.status)) item.status = 'ready'
    else item.status = 'outline'
  } else if (item.status === 'ready' || item.status === 'published') {
    item.status = 'draft'
  }
}

const handlers = {
  schedule(item, event) {
    if (typeof event.scheduledAt !== 'string' || Number.isNaN(Date.parse(event.scheduledAt))) throw new Error('排期时间无效')
    const next = new Date(event.scheduledAt).toISOString()
    if (next !== item.scheduledAt) delete item.remindedAt
    item.scheduledAt = next
    heal(item)
  },
  unschedule(item) {
    item.scheduledAt = null
    delete item.remindedAt
    if (item.status === 'outline') item.status = 'idea'
    heal(item)
  },
  setStatus(item, event) {
    if (!STATUSES.includes(event.status)) throw new Error('状态无效')
    item.status = event.status
    heal(item)
  },
}

export function reduce(state, event) {
  const item = state.items.find(row => row.id === event?.id)
  if (!item) throw new Error(`找不到这条灵感:${event?.id}`)
  const handler = Object.hasOwn(handlers, event?.type) ? handlers[event.type] : undefined
  if (!handler) throw new Error(`不支持的状态事件:${event?.type}`)
  handler(item, event, event.at ?? new Date().toISOString())
  return item
}