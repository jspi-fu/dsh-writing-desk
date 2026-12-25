import { BRIDGE_ADAPTERS } from './platforms.js'

const MAX_KNOWN_SITES = 80
const SAFE_ID = /^[\w-]{1,80}$/

const REASONS = {
  ready: '',
  login: '平台未登录，暂不可发布',
  offline: '站点未连接，请在扩展账号页检查',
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

export function platformCatalog({ targets = null, styles = [], siteIcons = {}, knownSites = [], draftIds = [] } = {}) {
  const icons = siteIcons && typeof siteIcons === 'object' ? siteIcons : {}
  const styleOf = id => (Array.isArray(styles) ? styles : []).find(style => (style?.platforms ?? []).includes(id)) ?? null
  const hidden = new Set(Array.isArray(targets?.hidden) ? targets.hidden : [])
  const siteNames = new Map([...knownRows(knownSites).values()].map(row => [row.id, row.name]))
  for (const site of Array.isArray(targets?.cms) ? targets.cms : []) {
    if (site && typeof site.id === 'string' && !siteNames.has(site.id)) siteNames.set(site.id, site.name || site.url || site.id)
  }
  const rows = new Map()
  const entry = (id, name, kind, state, canWrite = true) => {
    const style = styleOf(id)
    rows.set(id, {
      id, name, kind,
      icon: typeof icons[id] === 'string' ? icons[id] : '',
      state,
      reason: REASONS[state] ?? '',
      styleId: style?.id ?? null,
      styleName: style?.name ?? '',
      canWrite,
      canPublish: state === 'ready',
    })
  }
  for (const row of Array.isArray(targets?.platforms) ? targets.platforms : []) {
    if (!row || !Object.hasOwn(BRIDGE_ADAPTERS, row.id) || hidden.has(row.id) || row.authenticated !== true) continue
    entry(row.id, row.name || BRIDGE_ADAPTERS[row.id], 'platform', 'ready')
  }
  for (const site of Array.isArray(targets?.cms) ? targets.cms : []) {
    if (!site || hidden.has(site.id) || site.connected !== true) continue
    entry(site.id, site.name || site.url || site.id, 'site', 'ready')
  }
  for (const id of Array.isArray(draftIds) ? draftIds : []) {
    if (!id || id === 'general' || rows.has(id)) continue
    const platform = Object.hasOwn(BRIDGE_ADAPTERS, id)
    entry(id, platform ? BRIDGE_ADAPTERS[id] : siteNames.get(id) || id, platform ? 'platform' : 'site', platform ? 'login' : 'offline')
  }
  return [...rows.values()]
}
