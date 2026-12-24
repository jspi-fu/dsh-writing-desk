import { tr } from './i18n.js'
import { BRIDGE_ADAPTERS } from './platforms.js'

const MAX_KNOWN_SITES = 80
const SAFE_ID = /^[\w-]{1,80}$/

const REASONS = {
  ready: '',
  login: '平台未登录，暂不可发布',
  hidden: '已在扩展中隐藏',
  missing: '扩展未安装此平台',
  unknown: '扩展未连接，状态未知',
  offline: '站点未连接，请在扩展账号页检查',
  stale: '扩展未连接或站点已失效',
}

function knownRows(knownSites) {
  const rows = new Map()
  for (const row of Array.isArray(knownSites) ? knownSites : []) {
    if (!row || typeof row.id !== 'string' || !SAFE_ID.test(row.id)) continue
    rows.set(row.id, {
      id: row.id,
      name: typeof row.name === 'string' && row.name.trim() ? row.name.trim().slice(0, 100) : row.id,
      lastSeenAt: typeof row.lastSeenAt === 'string' ? row.lastSeenAt : '',
    })
  }
  return rows
}

export function rememberKnownSites(knownSites, sites, at = new Date().toISOString()) {
  const rows = knownRows(knownSites)
  const before = rows.size
  let changed = false
  for (const site of Array.isArray(sites) ? sites : []) {
    if (!site || typeof site.id !== 'string' || !SAFE_ID.test(site.id)) continue
    const name = typeof site.name === 'string' && site.name.trim() ? site.name.trim().slice(0, 100) : site.id
    const previous = rows.get(site.id)
    if (!previous) {
      rows.set(site.id, { id: site.id, name, lastSeenAt: at })
      changed = true
    } else if (previous.name !== name) {
      previous.name = name
      changed = true
    }
  }
  const list = [...rows.values()]
  while (list.length > MAX_KNOWN_SITES) list.shift()
  return { knownSites: list, changed: changed || list.length !== before }
}

export function platformCatalog({ targets = null, styles = [], siteIcons = {}, knownSites = [] } = {}) {
  const icons = siteIcons && typeof siteIcons === 'object' ? siteIcons : {}
  const styleOf = id => (Array.isArray(styles) ? styles : []).find(style => (style?.platforms ?? []).includes(id)) ?? null
  const hidden = new Set(Array.isArray(targets?.hidden) ? targets.hidden : [])
  const snapshots = new Map((Array.isArray(targets?.platforms) ? targets.platforms : []).map(row => [row.id, row]))
  const siteSnapshots = new Map((Array.isArray(targets?.cms) ? targets.cms : []).map(row => [row.id, row]))
  const entry = (id, name, kind, state) => {
    const style = styleOf(id)
    return {
      id, name, kind,
      icon: typeof icons[id] === 'string' ? icons[id] : '',
      state,
      reason: tr(REASONS[state] ?? ''),
      styleId: style?.id ?? null,
      styleName: style?.name ?? '',
      canWrite: true,
      canPublish: state === 'ready',
    }
  }
  const rows = []
  const seen = new Set()
  for (const [id, name] of Object.entries(BRIDGE_ADAPTERS)) {
    seen.add(id)
    const snapshot = snapshots.get(id)
    const state = hidden.has(id) ? 'hidden' : !targets ? 'unknown' : !snapshot ? 'missing' : snapshot.authenticated ? 'ready' : 'login'
    rows.push(entry(id, snapshot?.name || name, 'platform', state))
  }
  for (const [id, site] of siteSnapshots) {
    if (seen.has(id)) continue
    seen.add(id)
    rows.push(entry(id, site.name || site.url || id, 'site', site.connected ? 'ready' : 'offline'))
  }
  for (const site of knownRows(knownSites).values()) {
    if (seen.has(site.id)) continue
    seen.add(site.id)
    rows.push(entry(site.id, site.name, 'site', 'stale'))
  }
  return rows
}