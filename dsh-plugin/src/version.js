import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const VERSION_URLS = [
  'https://registry.npmjs.org/@jspi-fu/dsh-writing-desk/latest',
  'https://registry.npmmirror.com/@jspi-fu/dsh-writing-desk/latest',
]
const FETCH_TIMEOUT_MS = 8_000
const TTL_MS = 60 * 60 * 1000
const RETRY_MS = 30 * 1000

const CHANNEL_RANK = { alpha: 1, beta: 2, rc: 3 }

export function parseVersion(text) {
  if (typeof text !== 'string') return null
  const found = /^v?(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|rc)(?:\.(\d+))?)?(?:\+[0-9a-z.-]+)?$/i.exec(text.trim())
  if (!found) return null
  return {
    major: Number(found[1]),
    minor: Number(found[2]),
    patch: Number(found[3]),
    rank: found[4] ? CHANNEL_RANK[found[4].toLowerCase()] : 4,
    serial: found[5] ? Number(found[5]) : 0,
  }
}

export function isNewerRelease(latest, current) {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  if (a.major !== b.major) return a.major > b.major
  if (a.minor !== b.minor) return a.minor > b.minor
  if (a.patch !== b.patch) return a.patch > b.patch
  if (a.rank !== b.rank) return a.rank > b.rank
  return a.serial > b.serial
}

export function currentVersion() {
  try {
    const file = fileURLToPath(new URL('../package.json', import.meta.url))
    const version = JSON.parse(readFileSync(file, 'utf8')).version
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

async function fetchVersion(url, fetchImpl) {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetchImpl(url, { signal: abort.signal, headers: { accept: 'application/json' } })
    if (!res.ok) return null
    const body = await res.json()
    return typeof body?.version === 'string' ? body.version : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function createVersionCheck({ fetchImpl = fetch, now = Date.now } = {}) {
  const current = currentVersion()
  let latest = null
  let failed = false
  let checkedAt = null
  let inflight = null

  const stale = () => checkedAt === null || now() - checkedAt >= (failed ? RETRY_MS : TTL_MS)

  function snapshot() {
    return {
      ready: checkedAt !== null,
      current,
      latest,
      updateAvailable: latest !== null && current !== null ? isNewerRelease(latest, current) : null,
      failed,
      checkedAt: checkedAt === null ? null : new Date(checkedAt).toISOString(),
    }
  }

  async function refresh() {
    let value = null
    for (const url of VERSION_URLS) {
      value = await fetchVersion(url, fetchImpl)
      if (value !== null) break
    }
    failed = value === null
    if (value !== null) latest = value
    checkedAt = now()
  }

  async function read() {
    if (stale()) {
      if (!inflight) inflight = refresh().finally(() => { inflight = null })
      await inflight
    }
    return snapshot()
  }

  return { read }
}
