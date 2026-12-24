export const CMS_PROTOCOLS = ['wordpress', 'typecho', 'metaweblog']

const MAX_PLATFORMS = 50
const MAX_SITES = 50
const MAX_HIDDEN = 50
const SAFE_ID = /^[\w-]{1,80}$/
const SAFE_TYPE = /^[\w-]{1,40}$/
const LIMIT_RANGES = {
  titleMax: [1, 1000],
  bodyMax: [1, 1000000],
  digestMax: [1, 10000],
  tagsMax: [1, 1000],
  imagesMin: [0, 100],
  imagesMax: [1, 1000],
  coverTextMax: [1, 1000],
}
const RATIO_MIN = 0.05
const RATIO_MAX = 10
const MAX_RATIOS = 8

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value, cap) {
  return typeof value === 'string' ? value.slice(0, cap) : ''
}

function safeId(value) {
  return typeof value === 'string' && SAFE_ID.test(value) ? value : ''
}

function safeType(value) {
  return typeof value === 'string' && SAFE_TYPE.test(value) ? value : ''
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
  return Object.keys(out).length ? out : undefined
}

function siteRow(row) {
  const id = safeId(row.id)
  const type = safeType(row.type)
  if (!id || !type) return null
  const limitsValue = limits(row.limits)
  return {
    id,
    type,
    name: text(row.name, 100),
    url: text(row.url, 500),
    username: text(row.username, 200),
    connected: row.connected === true,
    ...(limitsValue ? { limits: limitsValue } : {}),
  }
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
    if (!isRecord(row)) continue
    const site = siteRow(row)
    if (!site || !CMS_PROTOCOLS.includes(row.type)) continue
    cms.push(site)
    if (cms.length >= MAX_SITES) break
  }

  const connections = []
  for (const row of Array.isArray(body.connections) ? body.connections : []) {
    if (!isRecord(row)) continue
    const site = siteRow(row)
    if (!site) continue
    connections.push(site)
    if (connections.length >= MAX_SITES) break
  }

  const hidden = [...new Set((Array.isArray(body.hidden) ? body.hidden : []).map(safeId).filter(Boolean))]
    .slice(0, MAX_HIDDEN)

  return {
    at: typeof body.at === 'string' ? body.at.slice(0, 40) : new Date().toISOString(),
    platforms,
    cms,
    connections,
    hidden,
  }
}
