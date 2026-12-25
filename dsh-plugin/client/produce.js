import { BRIDGE_ADAPTERS } from '../src/platforms.js'
import { platformCatalog } from '../src/platform-catalog.js'
import { draftOf, draftSessionIds, GENERAL_DRAFT, workTitle } from '../src/work.js'
import { createWork, createWorkVariant, getDesk, setDesk, toast } from './desk.js'
import { openProduceSession, produceRequestText, targetStyleName } from './session-link.js'
import { t } from './i18n.js'

const CHINESE_TARGETS = Object.fromEntries(Object.entries(BRIDGE_ADAPTERS).map(([id, name]) => [name, id]))
const TARGET_ORDER = Object.keys(BRIDGE_ADAPTERS)

export function normalizeProduceTargets(targets) {
  const list = Array.isArray(targets) ? targets : typeof targets === 'string' ? [targets] : []
  const ids = list
    .map(value => typeof value === 'string' ? (CHINESE_TARGETS[value.trim()] ?? value.trim()) : '')
    .filter(id => id && id.length <= 80)
  return [...new Set(ids)]
}

export function produceTargetOptions() {
  const state = getDesk().state ?? {}
  const catalog = platformCatalog({
    targets: getDesk().dispatchTargets,
    styles: state.styles,
    siteIcons: state.siteIcons ?? {},
    knownSites: state.knownSites,
  }).filter(row => row.canWrite && row.state !== 'stale' && row.state !== 'missing')
  const order = row => TARGET_ORDER.includes(row.id) ? TARGET_ORDER.indexOf(row.id) : TARGET_ORDER.length
  const rows = [
    ...catalog.map(row => ({ id: row.id, label: row.name, styleName: row.styleName || targetStyleName(row.id), bound: Boolean(row.styleId), general: false })).sort((a, b) => order(a) - order(b)),
    { id: GENERAL_DRAFT, label: t('通用稿'), styleName: targetStyleName(GENERAL_DRAFT), bound: false, general: true },
  ]
  const seen = new Set()
  return rows.filter(row => row.id && !seen.has(row.id) && (seen.add(row.id), true))
}

function scheduledTargets(input) {
  const state = getDesk().state ?? {}
  const itemIds = new Set(Array.isArray(input.itemIds) ? input.itemIds : [])
  for (const capsuleId of Array.isArray(input.capsuleIds) ? input.capsuleIds : []) {
    for (const itemId of (state.capsules ?? []).find(row => row.id === capsuleId)?.itemIds ?? []) itemIds.add(itemId)
  }
  return normalizeProduceTargets([...itemIds]
    .map(itemId => (state.items ?? []).find(row => row.id === itemId))
    .filter(item => item?.scheduledAt && item.platform)
    .map(item => item.platform))
}

function freshWork(workId) {
  return (getDesk().state?.works ?? []).find(row => row.id === workId) ?? null
}

async function ensureVariants(workId, targets, sourceDraftId) {
  for (const targetId of targets) {
    if (targetId === GENERAL_DRAFT) continue
    const work = freshWork(workId)
    if (!work || draftOf(work, targetId)) continue
    const source = draftOf(work, sourceDraftId)
    if (!(await createWorkVariant(workId, targetId, sourceDraftId, source?.rev ?? 0))) return false
  }
  return true
}

export async function startProduce(input = {}) {
  const targets = normalizeProduceTargets(input.targets)
  if (!targets.length) targets.push(...scheduledTargets(input))
  if (!targets.length) {
    setDesk({ produce: { input } })
    return false
  }
  const workId = input.workId || await createWork({ itemIds: input.itemIds, capsuleIds: input.capsuleIds })
  if (!workId) return false
  const opened = freshWork(workId)
  if (!opened) {
    toast(t('找不到这篇作品'), { error: true })
    return false
  }
  const sourceDraftId = input.sourceDraftId && draftOf(opened, input.sourceDraftId) ? input.sourceDraftId : GENERAL_DRAFT
  if (!(await ensureVariants(workId, targets, sourceDraftId))) return false
  const work = freshWork(workId)
  const draftIds = targets.filter(targetId => draftOf(work, targetId))
  if (!draftIds.length) {
    toast(t('没有可引用的稿件'), { error: true })
    return false
  }
  setDesk({ produceTarget: draftIds[0], produceTargets: draftIds, lastProduce: { workId, draftId: draftIds[0], draftIds } })
  const request = produceRequestText(draftIds, sourceDraftId, input.intent ?? '', draftOf(work, sourceDraftId)?.contentRev ?? 0)
  const sessionId = input.newSession ? null : input.sessionId || draftSessionIds(work, sourceDraftId).at(-1) || null
  return openProduceSession(workId, draftIds, {
    request,
    sessionId,
    success: t('已打开《{title}》的创作会话，请求在输入框里', { title: workTitle(work) || t('未命名作品') }),
  })
}

export { openProduceSession }
