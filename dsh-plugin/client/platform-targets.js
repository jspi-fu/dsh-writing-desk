import { platformCatalog } from '../src/platform-catalog.js'

export function platformEntries(targets, siteIcons = {}, platformIcons = {}, styles = [], knownSites = [], draftIds = []) {
  return platformCatalog({ targets, styles, siteIcons: { ...platformIcons, ...siteIcons }, knownSites, draftIds }).map(row => ({
    ...row,
    connected: row.kind === 'platform' ? row.state !== 'hidden' && row.state !== 'missing' : row.state === 'ready',
  }))
}

export function siteInitial(name) {
  return Array.from(String(name ?? '').trim())[0] || '·'
}
