export const CMS_PROTOCOLS = ['wordpress', 'typecho', 'metaweblog']

import { LIMIT_RANGES, MAX_RATIOS, RATIO_MAX, RATIO_MIN } from './platforms.js'

const MAX_PLATFORMS = 50
const MAX_SITES = 50
const MAX_HIDDEN = 50
const SAFE_ID = /^[\w-]{1,80}$/

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value, cap) {
  return typeof value === 'string' ? value.slice(0, cap) : ''
}

function safeId(value) {
  return typeof value === 'string' && SAFE_ID.test(value) ? value : ''
}

function limits(value) {
  if (!isRecord(value)) return undefined
  const out = {}
  for (const [key, [min, max]] of Object.entries(LIMIT_RANGES)) {
    const number = value[key]
    if (!Number.isSafeInteger(number) || number < min || number > max) continue
    out[key] = number
  }
  if (Array.isArray(value.coverRatios)) {
    const ratios = [...new Set(value.coverRatios.filter(number => Number.isFinite(number) && number >= RATIO_MIN && number <= RATIO_MAX))]
      .slice(0, MAX_RATIOS)
    if (ratios.length) out.coverRatios = ratios
  }
  if (out.imagesMin !== undefined && out.imagesMax !== undefined && out.imagesMin > out.imagesMax) {
    delete out.imagesMin
    delete out.imagesMax
  }
  return Object.keys(out).length ? out : undefined
}

export function sanitizeTargetSnapshot(body) {
  if (!isRecord(body)) return null

  const platforms = []
  for (const row of Array.isArray(body.platforms) ? body.platforms : []) {
    if (!isRecord(row)) continue
    const id = safeId(row.id)
    if (!id) continue
    const limitsValue = limits(row.limits)
    platforms.push({ id, name: text(row.name, 100), authenticated: row.authenticated === true, ...(limitsValue ? { limits: limitsValue } : {}) })
    if (platforms.length >= MAX_PLATFORMS) break
  }

  const cms = []
  for (const row of Array.isArray(body.cms) ? body.cms : []) {
    if (!isRecord(row) || !CMS_PROTOCOLS.includes(row.type)) continue
    const id = safeId(row.id)
    if (!id) continue
    const limitsValue = limits(row.limits)
    cms.push({
      id,
      type: row.type,
      name: text(row.name, 100),
      url: text(row.url, 500),
      username: text(row.username, 200),
      connected: row.connected === true,
      ...(limitsValue ? { limits: limitsValue } : {}),
    })
    if (cms.length >= MAX_SITES) break
  }

  const hidden = [...new Set((Array.isArray(body.hidden) ? body.hidden : []).map(safeId).filter(Boolean))]
    .slice(0, MAX_HIDDEN)

  return {
    at: typeof body.at === 'string' ? body.at.slice(0, 40) : new Date().toISOString(),
    platforms,
    cms,
    hidden,
  }
}
