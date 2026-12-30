import { BRIDGE_ADAPTERS } from './platforms.js'
import { isKnownDraftTarget } from './targets.js'
import { ruleKey } from './skill-package.js'

export const DATA_COLLECTIONS = ['items', 'capsules', 'works', 'skills', 'styles']
const SAFE_PLATFORM_ID = /^[\w-]{1,80}$/
const isRow = row => row && typeof row === 'object' && !Array.isArray(row)
const isConfirmedRule = rule => rule?.status === 'active' || rule?.status === 'exported'
const isEffectiveRule = rule => rule?.sample !== true && isConfirmedRule(rule)

function addById(state, key, rows, includeSamples) {
  const target = Array.isArray(state[key]) ? state[key] : (state[key] = [])
  const ids = new Set(target.filter(isRow).map(row => row.id).filter(Boolean))
  let count = 0
  for (const source of rows) {
    if (!isRow(source)) continue
    if (!includeSamples && source.sample === true) continue
    const id = typeof source.id === 'string' && source.id ? source.id : ''
    if (!id || ids.has(id)) continue
    target.push({ ...source, id })
    ids.add(id)
    count += 1
  }
  return count
}

function importStyles(state, rows, { includeSamples, targets, knownSites }) {
  const styles = Array.isArray(state.styles) ? state.styles : (state.styles = [])
  const styleIds = new Set(styles.filter(isRow).map(row => row.id).filter(Boolean))
  const taken = new Set(styles.flatMap(row => (Array.isArray(row?.platforms) ? row.platforms : []).filter(id => typeof id === 'string')))
  let added = 0
  let removed = 0
  for (const source of rows) {
    if (!isRow(source)) continue
    if (!includeSamples && source.sample === true) continue
    const id = typeof source.id === 'string' && source.id ? source.id : ''
    if (!id || styleIds.has(id)) continue
    const platforms = []
    for (const platformId of [...new Set((Array.isArray(source.platforms) ? source.platforms : []).filter(value => typeof value === 'string'))]) {
      const known = SAFE_PLATFORM_ID.test(platformId) && (Object.hasOwn(BRIDGE_ADAPTERS, platformId) || isKnownDraftTarget(platformId, targets, knownSites))
      if (!known || taken.has(platformId)) {
        removed += 1
        continue
      }
      platforms.push(platformId)
      taken.add(platformId)
    }
    styles.push({ ...source, id, platforms })
    styleIds.add(id)
    added += 1
  }
  return { added, removed }
}

function importSkills(state, rows, includeSamples) {
  const skills = Array.isArray(state.skills) ? state.skills : (state.skills = [])
  const ids = new Set(skills.filter(isRow).map(row => row.id).filter(Boolean))
  const byKey = new Map()
  for (const row of skills) if (isRow(row) && row.name && row.rule) byKey.set(ruleKey(row), row)
  let added = 0
  for (const source of rows) {
    if (!isRow(source)) continue
    if (!includeSamples && source.sample === true) continue
    if (!isConfirmedRule(source)) continue
    const name = typeof source.name === 'string' ? source.name.trim() : ''
    const rule = typeof source.rule === 'string' ? source.rule.trim() : ''
    if (!name || !rule) continue
    const key = ruleKey({ name, rule })
    const existing = byKey.get(key)
    if (existing) {
      if (!isEffectiveRule(existing) && source.sample !== true) {
        existing.status = 'active'
        delete existing.sample
        added += 1
      }
      continue
    }
    let id = typeof source.id === 'string' && source.id.trim() ? source.id.trim() : `k_${key}`
    if (ids.has(id)) {
      const base = id
      for (let n = 2; ids.has(id); n += 1) id = `${base}#${n}`
    }
    const row = {
      id,
      name,
      rule,
      status: 'active',
      origin: source.origin === 'distilled' ? 'distilled' : 'manual',
      observation: typeof source.observation === 'string' ? source.observation.trim() : '',
      evidence: typeof source.evidence === 'string' ? source.evidence.trim() : '',
      support: Number.isFinite(source.support) ? source.support : 0,
      ...(typeof source.createdAt === 'string' ? { createdAt: source.createdAt } : {}),
      ...(source.sample === true ? { sample: true } : {}),
    }
    skills.push(row)
    ids.add(id)
    byKey.set(key, row)
    added += 1
  }
  return added
}

function importProse(state, rows) {
  const prose = Array.isArray(state.skillProse) ? state.skillProse : (state.skillProse = [])
  const seen = new Set(prose.filter(line => typeof line === 'string').map(line => line.trim()).filter(Boolean))
  let added = 0
  for (const line of rows) {
    if (typeof line !== 'string') continue
    const clean = line.replace(/\s+$/, '')
    const key = clean.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    prose.push(clean)
    added += 1
  }
  return added
}

export function importData(state, incoming, { includeSamples = false, targets = null } = {}) {
  const data = incoming?.data ?? incoming?.state ?? incoming
  const added = {}
  for (const key of ['items', 'capsules', 'works']) added[key] = addById(state, key, Array.isArray(data?.[key]) ? data[key] : [], includeSamples)
  const knownSites = Array.isArray(state.knownSites) ? state.knownSites : []
  const styles = importStyles(state, Array.isArray(data?.styles) ? data.styles : [], { includeSamples, targets, knownSites })
  added.styles = styles.added
  added.skills = importSkills(state, Array.isArray(data?.skills) ? data.skills : [], includeSamples)
  const proseLines = importProse(state, Array.isArray(data?.skillProse) ? data.skillProse : [])
  const itemIds = new Set((Array.isArray(state.items) ? state.items : []).filter(isRow).map(row => row.id))
  for (const capsule of Array.isArray(state.capsules) ? state.capsules : []) {
    if (isRow(capsule) && Array.isArray(capsule.itemIds)) {
      capsule.itemIds = capsule.itemIds.filter(id => itemIds.has(id))
    }
  }
  return { added, proseLines, platformsRemoved: styles.removed }
}