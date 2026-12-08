const TIMEOUT_MS = 3000
const TURN_MS = 650

export function createBridgeMonitor({
  fetchStatus, subscribeStatus, onChange, ownerDocument = globalThis.document, ownerWindow = globalThis.window,
  now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout,
  reducedMotion = () => ownerWindow?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
}) {
  let running = false, active = null, stream = null, retry = null, hold = null, refreshStarted = 0
  let revision = 0, retryDelay = 1000
  let state = { bridge: null, error: false, refreshing: false }
  const visible = () => ownerDocument?.visibilityState !== 'hidden'
  const change = patch => { if (running) { state = { ...state, ...patch }; onChange(state) } }
  const clear = timer => { if (timer !== null) clearTimer(timer) }
  const finishRefresh = () => {
    if (!state.refreshing) return
    const remaining = reducedMotion() ? 0 : TURN_MS - (now() - refreshStarted)
    clear(hold)
    if (remaining > 0) hold = setTimer(() => { hold = null; change({ refreshing: false }) }, remaining)
    else change({ refreshing: false })
  }
  const closeStream = () => {
    const feed = stream
    stream = null
    feed?.stop?.()
  }
  const connect = () => {
    if (!running || !visible() || stream) return
    clear(retry); retry = null
    const feed = { stop: null }
    stream = feed
    const failed = () => {
      if (!running || stream !== feed) return
      revision++
      closeStream()
      change({ bridge: null, error: true })
      if (visible()) {
        retry = setTimer(() => { retry = null; connect() }, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 5000)
      }
    }
    try {
      feed.stop = subscribeStatus({
        onStatus(bridge) {
          if (!running || stream !== feed) return
          if (typeof bridge?.connected !== 'boolean') { failed(); return }
          revision++
          retryDelay = 1000
          change({ bridge, error: false })
        },
        onError: failed,
      })
      if (stream !== feed) feed.stop?.()
    } catch { failed() }
  }
  const invalidate = () => {
    revision++
    clear(retry); retry = null
    clear(hold); hold = null
    closeStream()
    if (active) {
      const run = active
      active = null
      clear(run.timer)
      run.controller.abort()
    }
    change({ refreshing: false })
  }
  const check = manual => {
    if (!running || !visible() || (manual && state.refreshing)) return
    if (manual) { refreshStarted = now(); change({ refreshing: true }) }
    if (active) return
    const run = { controller: new AbortController(), timer: null, revision }
    active = run
    const timeout = new Promise((_, reject) => {
      run.timer = setTimer(() => { run.controller.abort(); reject(new Error('Bridge status timed out')) }, TIMEOUT_MS)
    })
    Promise.race([Promise.resolve().then(() => fetchStatus(run.controller.signal)), timeout])
      .then(bridge => {
        if (typeof bridge?.connected !== 'boolean') throw new Error('Invalid bridge status')
        if (running && active === run && revision === run.revision) change({ bridge, error: false })
      })
      .catch(() => { if (running && active === run && revision === run.revision) change({ bridge: null, error: true }) })
      .finally(() => {
        clear(run.timer)
        if (!running || active !== run) return
        active = null
        finishRefresh()
      })
  }
  const resume = () => {
    if (!running) return
    invalidate()
    if (visible()) {
      retryDelay = 1000
      change({ bridge: null, error: false })
      connect()
      check(false)
    }
  }
  const onVisibility = () => { if (visible()) resume(); else invalidate() }
  return {
    start() {
      if (running) return
      running = true
      retryDelay = 1000
      change({ bridge: null, error: false, refreshing: false })
      ownerDocument?.addEventListener('visibilitychange', onVisibility)
      ownerWindow?.addEventListener('focus', resume)
      ownerWindow?.addEventListener('pageshow', resume)
      connect()
    },
    refresh() { if (!state.refreshing) { connect(); check(true) } },
    stop() {
      running = false
      invalidate()
      ownerDocument?.removeEventListener('visibilitychange', onVisibility)
      ownerWindow?.removeEventListener('focus', resume)
      ownerWindow?.removeEventListener('pageshow', resume)
    },
  }
}
