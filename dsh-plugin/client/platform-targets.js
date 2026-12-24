import { BRIDGE_ADAPTERS } from '../src/platforms.js'

export function platformEntries(targets, siteIcons = {}, platformIcons = {}) {
  const builtin = Object.entries(BRIDGE_ADAPTERS).map(([id, name]) => ({
    id,
    name,
    kind: 'platform',
    icon: platformIcons[id] ?? '',
    connected: true,
  }))
  const sites = (targets?.cms ?? []).map(site => ({
    id: site.id,
    name: site.name || site.url || site.id,
    kind: 'site',
    icon: typeof siteIcons?.[site.id] === 'string' ? siteIcons[site.id] : '',
    connected: site.connected === true,
  }))
  return [...builtin, ...sites]
}

export function siteInitial(name) {
  return Array.from(String(name ?? '').trim())[0] || '·'
}
