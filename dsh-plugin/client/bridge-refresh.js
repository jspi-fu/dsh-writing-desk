import { subscribeBridgeStream } from './bridge-stream.js'

const RETRY_DELAYS = [1000, 2000, 5000]
const REFRESH_DELAY = 120

export function createBridgeRefresh({
  url, headers = {}, refresh, onStatus, onError,
  fetchStream = globalThis.fetch,
  setTimer = setTimeout, clearTimer = clearTimeout,
  retryDelays = RETRY_DELAYS,
  refreshDelay = REFRESH_DELAY,
} = {}) {
  let stopped = false
  let current = null
  let retryTimer = null
  let refreshTimer = null
  let retryStep = 0
  let catalogAt

  const fail = (feed, error) => {
    if (stopped || current !== feed || feed.dead) return
    feed.dead = true
    current = null
    catalogAt = undefined
    onError?.(error)
    const delay = retryDelays[Math.min(retryStep, retryDelays.length - 1)]
    retryStep += 1
    retryTimer = setTimer(() => {
      retryTimer = null
      connect()
    }, delay)
    retryTimer?.unref?.()
  }

  function connect() {
    if (stopped) return
    const feed = { dead: false, stop: null }
    current = feed
    try {
      feed.stop = subscribeBridgeStream({
        url, headers, fetchStream, setTimer, clearTimer,
        onStatus(bridge) {
          if (stopped || current !== feed || feed.dead) return
          retryStep = 0
          onStatus?.(bridge)
          const next = typeof bridge?.catalogAt === 'string' ? bridge.catalogAt : null
          if (catalogAt !== undefined && next === catalogAt) return
          catalogAt = next
          clearTimer(refreshTimer)
          refreshTimer = setTimer(() => {
            refreshTimer = null
            if (!stopped) refresh()
          }, refreshDelay)
          refreshTimer?.unref?.()
        },
        onError: error => fail(feed, error),
      })
      if (current !== feed) feed.stop?.()
    } catch (error) {
      fail(feed, error)
    }
  }

  connect()

  return () => {
    if (stopped) return
    stopped = true
    clearTimer(refreshTimer)
    refreshTimer = null
    clearTimer(retryTimer)
    retryTimer = null
    const feed = current
    current = null
    feed?.stop?.()
  }
}
