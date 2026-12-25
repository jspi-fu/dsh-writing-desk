import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dshHome } from './store.js'
import { BRIDGE_ADAPTERS } from './platforms.js'
import { sanitizeTargetSnapshot } from './targets-schema.js'

export function targetsPath() {
  return join(dshHome(), 'writing-desk', 'bridge', 'targets.json')
}

export async function readDispatchTargets() {
  let raw
  try {
    raw = JSON.parse(await readFile(targetsPath(), 'utf8'))
  } catch {
    return null
  }
  const snapshot = sanitizeTargetSnapshot(raw)
  if (!snapshot) return null

  const platforms = snapshot.platforms
    .filter(row => Object.hasOwn(BRIDGE_ADAPTERS, row.id))
    .map(row => ({
      id: row.id,
      name: row.name || BRIDGE_ADAPTERS[row.id],
      authenticated: row.authenticated,
      ...(row.limits ? { limits: row.limits } : {}),
    }))

  return { at: snapshot.at, platforms, cms: snapshot.cms, hidden: snapshot.hidden }
}

export function isStaticDispatchTarget(id) {
  return typeof id === 'string' && Object.hasOwn(BRIDGE_ADAPTERS, id)
}

export function isDispatchTarget(id, targets) {
  if (isStaticDispatchTarget(id)) return true
  return Array.isArray(targets?.cms) && targets.cms.some(site => site.id === id)
}

export function isKnownDraftTarget(id, targets, knownSites = []) {
  if (isDispatchTarget(id, targets)) return true
  return Array.isArray(knownSites) && knownSites.some(site => site?.id === id)
}

export function isWritableDraftTarget(id, targets) {
  if (!isStaticDispatchTarget(id) && !(Array.isArray(targets?.cms) && targets.cms.some(site => site.id === id))) return false
  if (!targets) return isStaticDispatchTarget(id)
  if (Array.isArray(targets?.hidden) && targets.hidden.includes(id)) return false
  if (Array.isArray(targets.platforms) && targets.platforms.some(row => row.id === id && row.authenticated === true)) return true
  return Array.isArray(targets.cms) && targets.cms.some(site => site.id === id && site.connected === true)
}

export function targetLabel(id, targets) {
  if (Object.hasOwn(BRIDGE_ADAPTERS, id)) return BRIDGE_ADAPTERS[id]
  return targets?.cms?.find(site => site.id === id)?.name || id
}
