export interface DispatchTargetLimits {
  titleMax?: number
  bodyMax?: number
  digestMax?: number
  tagsMax?: number
  imagesMin?: number
  imagesMax?: number
  coverTextMax?: number
  coverRatios?: number[]
}

export interface DispatchTargetPlatform {
  id: string
  name: string
  authenticated: boolean
  limits?: DispatchTargetLimits
}

export interface DispatchTargetSite {
  id: string
  type: string
  name: string
  url: string
  username: string
  connected: boolean
  limits?: DispatchTargetLimits
}

export interface DispatchTargetSnapshot {
  at: string
  platforms: DispatchTargetPlatform[]
  cms: DispatchTargetSite[]
  connections: DispatchTargetSite[]
  hidden: string[]
}

const MAX_PLATFORMS = 50
const MAX_SITES = 50
const MAX_HIDDEN = 50
const SAFE_ID = /^[\w-]{1,80}$/
const SAFE_TYPE = /^[\w-]{1,40}$/
const LIMIT_RANGES: Record<keyof Omit<DispatchTargetLimits, 'coverRatios'>, [number, number]> = {
  titleMax: [1, 1000],
  bodyMax: [1, 1000000],
  digestMax: [1, 10000],
  tagsMax: [1, 1000],
  imagesMin: [0, 100],
  imagesMax: [1, 1000],
  coverTextMax: [1, 1000],
}

const XIAOHONGSHU_LIMITS: DispatchTargetLimits = {
  titleMax: 20,
  bodyMax: 1000,
  tagsMax: 10,
  imagesMin: 1,
  imagesMax: 18,
  coverRatios: [0.75],
}

export const PLATFORM_LIMITS: Record<string, DispatchTargetLimits> = {
  weixin: { titleMax: 64, bodyMax: 30000, digestMax: 120, coverTextMax: 40, coverRatios: [2.35, 1] },
  xiaohongshu: XIAOHONGSHU_LIMITS,
}

function str(value: unknown, cap: number): string {
  return typeof value === 'string' ? value.trim().slice(0, cap) : ''
}

function safeId(value: unknown): string {
  const id = typeof value === 'string' ? value.trim() : ''
  return SAFE_ID.test(id) ? id : ''
}

function safeType(value: unknown): string {
  const type = typeof value === 'string' ? value.trim() : ''
  return SAFE_TYPE.test(type) ? type : ''
}

export function cleanLimits(value: unknown): DispatchTargetLimits | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const out: DispatchTargetLimits = {}
  for (const [key, [min, max]] of Object.entries(LIMIT_RANGES)) {
    const value = record[key]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) continue
    ;(out as Record<string, number>)[key] = value
  }
  if (Array.isArray(record.coverRatios)) {
    const ratios = [...new Set(record.coverRatios.filter((number): number is number => typeof number === 'number' && Number.isFinite(number) && number >= 0.05 && number <= 10))].slice(0, 8)
    if (ratios.length) out.coverRatios = ratios
  }
  return Object.keys(out).length ? out : undefined
}

function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(safeId).filter(Boolean))].slice(0, MAX_HIDDEN)
}

export function mergePlatformRows(metas: unknown, cached: unknown): Array<Record<string, unknown>> {
  const prior = new Map<string, Record<string, unknown>>()
  for (const row of Array.isArray(cached) ? cached : []) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    const id = safeId(record.id)
    if (id && !prior.has(id)) prior.set(id, record)
  }
  const merged: Array<Record<string, unknown>> = []
  const seen = new Set<string>()
  for (const meta of Array.isArray(metas) ? metas : []) {
    if (!meta || typeof meta !== 'object') continue
    const record = meta as Record<string, unknown>
    const id = safeId(record.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const cachedRow = prior.get(id)
    merged.push({
      ...record,
      id,
      name: str(record.name, 100) || id,
      isAuthenticated: cachedRow?.isAuthenticated === true,
      username: cachedRow?.username,
      error: cachedRow?.error,
      sourceType: 'dsl',
    })
  }
  for (const [id, record] of prior) {
    if (seen.has(id) || record.sourceType !== 'cms') continue
    merged.push(record)
  }
  return merged
}

export function buildTargetSnapshot(input: {
  platforms?: unknown
  cmsAccounts?: unknown
  connections?: unknown
  hidden?: unknown
  at?: string
}): DispatchTargetSnapshot {
  const platforms: DispatchTargetPlatform[] = []
  const seenPlatforms = new Set<string>()
  for (const row of Array.isArray(input.platforms) ? input.platforms : []) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    if (record.sourceType === 'cms') continue
    const id = safeId(record.id)
    if (!id || seenPlatforms.has(id)) continue
    seenPlatforms.add(id)
    const limits = cleanLimits(record.limits) ?? PLATFORM_LIMITS[id]
    platforms.push({
      id,
      name: str(record.name, 100) || id,
      authenticated: record.isAuthenticated === true,
      ...(limits && Object.keys(limits).length ? { limits } : {}),
    })
    if (platforms.length >= MAX_PLATFORMS) break
  }

  const cms: DispatchTargetSite[] = []
  const seenSites = new Set<string>()
  for (const row of Array.isArray(input.cmsAccounts) ? input.cmsAccounts : []) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    const id = safeId(record.id)
    const type = safeType(record.type)
    if (!id || !type || seenSites.has(id)) continue
    seenSites.add(id)
    const limits = cleanLimits(record.limits)
    cms.push({
      id,
      type,
      name: str(record.name, 100) || id,
      url: str(record.url, 500),
      username: str(record.username, 200),
      connected: record.connectionStatus === 'verified',
      ...(limits ? { limits } : {}),
    })
    if (cms.length >= MAX_SITES) break
  }

  const connections: DispatchTargetSite[] = []
  const seenConnections = new Set<string>()
  for (const row of Array.isArray(input.connections) ? input.connections : []) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    const id = safeId(record.id)
    const type = safeType(record.type)
    if (!id || !type || seenConnections.has(id) || seenSites.has(id)) continue
    seenConnections.add(id)
    const limits = cleanLimits(record.limits)
    connections.push({
      id,
      type,
      name: str(record.name, 100) || id,
      url: str(record.url, 500),
      username: str(record.username, 200),
      connected: record.connected === true || record.connectionStatus === 'verified',
      ...(limits ? { limits } : {}),
    })
    if (connections.length >= MAX_SITES) break
  }

  return {
    at: typeof input.at === 'string' && input.at ? input.at : new Date().toISOString(),
    platforms,
    cms,
    connections,
    hidden: idList(input.hidden),
  }
}
