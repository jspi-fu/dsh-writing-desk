import React from 'react'

const NPM_URL = 'https://www.npmjs.com/package/@jspi-fu/dsh-writing-desk'
const CACHE_TTL_MS = 60 * 60 * 1000
const RETRY_MS = 30 * 1000
const RETRY_MAX = 5

let cache = null
let inflight = null

function fresh() {
  if (!cache) return false
  return Date.now() - cache.at < (cache.failed ? RETRY_MS : CACHE_TTL_MS)
}

async function fetchVersion() {
  const res = await fetch('/writing-desk/version', { headers: { 'x-writing-desk-lang': document.documentElement.lang || 'zh' } })
  if (!res.ok) throw new Error(`version ${res.status}`)
  return res.json()
}

export async function readVersionInfo() {
  if (fresh()) return cache
  if (!inflight) {
    inflight = fetchVersion()
      .then(info => { cache = { ...info, at: Date.now() } })
      .catch(() => { if (cache) cache = { ...cache, at: Date.now(), failed: true } })
      .finally(() => { inflight = null })
  }
  await inflight
  return cache
}

export function useVersionInfo() {
  const [info, setInfo] = React.useState(cache)
  React.useEffect(() => {
    let alive = true
    let timer = null
    let tries = 0
    const tick = async () => {
      const next = await readVersionInfo()
      if (!alive) return
      if (next) setInfo(next)
      if ((!next || next.failed) && tries < RETRY_MAX) {
        tries += 1
        timer = setTimeout(tick, RETRY_MS)
      }
    }
    tick()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [])
  return info
}

export function updateUrl(info) {
  return info?.updateAvailable ? NPM_URL : null
}
