const INITIAL_MS = 3000
const IDLE_MS = 10000
const MAX_FRAME = 65536

export function subscribeBridgeStream({
  url, headers = {}, onStatus, onError, fetchStream = globalThis.fetch,
  setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  const controller = new AbortController()
  let closed = false, reader = null, initial = null, idle = null
  let line = '', skipLF = false, event = '', data = [], size = 0
  const clear = timer => { if (timer !== null) clearTimer(timer) }
  const close = () => {
    if (closed) return
    closed = true
    clear(initial); clear(idle)
    initial = null; idle = null
    controller.abort()
    if (reader) void reader.cancel().catch(() => {})
  }
  const fail = error => {
    if (closed) return
    close()
    onError(error)
  }
  const activity = () => {
    clear(idle)
    idle = setTimer(() => fail(new Error('Bridge stream timed out')), IDLE_MS)
  }
  const consumeLine = value => {
    if (value.startsWith(':')) { activity(); return }
    if (value === '') {
      if (event === 'unavailable') throw new Error('Bridge status unavailable')
      if (data.length && event === 'status') {
        const bridge = JSON.parse(data.join('\n'))
        if (typeof bridge?.connected !== 'boolean') throw new Error('Invalid bridge status')
        clear(initial); initial = null
        activity()
        onStatus(bridge)
      }
      event = ''; data = []; size = 0
      return
    }
    size += value.length
    if (size > MAX_FRAME) throw new Error('Bridge event too large')
    const colon = value.indexOf(':')
    const field = colon < 0 ? value : value.slice(0, colon)
    let content = colon < 0 ? '' : value.slice(colon + 1)
    if (content.startsWith(' ')) content = content.slice(1)
    if (field === 'event') event = content
    if (field === 'data') data.push(content)
  }
  const consume = text => {
    for (const char of text) {
      if (closed) return
      if (skipLF) { skipLF = false; if (char === '\n') continue }
      if (char === '\n' || char === '\r') {
        consumeLine(line); line = ''; skipLF = char === '\r'
      } else {
        line += char
        if (line.length > MAX_FRAME) throw new Error('Bridge event too large')
      }
    }
  }
  initial = setTimer(() => fail(new Error('Bridge initial status timed out')), INITIAL_MS)
  void (async () => {
    try {
      const response = await fetchStream(url, {
        headers: { ...headers, accept: 'text/event-stream' }, credentials: 'same-origin',
        cache: 'no-store', signal: controller.signal,
      })
      if (closed) { void response.body?.cancel().catch(() => {}); return }
      const contentType = (response.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase()
      if (!response.ok || contentType !== 'text/event-stream' || !response.body) {
        void response.body?.cancel().catch(() => {})
        throw Object.assign(new Error('Bridge stream request failed'), { status: response.status })
      }
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      while (!closed) {
        const chunk = await reader.read()
        if (closed) return
        if (chunk.done) throw new Error('Bridge stream closed')
        consume(decoder.decode(chunk.value, { stream: true }))
      }
    } catch (error) { fail(error) }
    finally { if (reader) reader.releaseLock() }
  })()
  return close
}
