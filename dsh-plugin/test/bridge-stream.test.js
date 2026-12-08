import assert from 'node:assert/strict'
import { test } from 'node:test'
import { subscribeBridgeStream } from '../client/bridge-stream.js'

const drain = async () => { for (let n = 0; n < 32; n++) await Promise.resolve() }
const encoder = new TextEncoder()
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function clock() {
  let time = 0, sequence = 0
  const timers = new Map()
  return {
    timers,
    setTimer(fn, delay) { const id = ++sequence; timers.set(id, { fn, at: time + delay }); return id },
    clearTimer(id) { timers.delete(id) },
    async advance(amount) {
      const end = time + amount
      for (;;) {
        const next = [...timers.entries()].filter(([, row]) => row.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        time = next[1].at; timers.delete(next[0]); next[1].fn(); await drain()
      }
      time = end; await drain()
    },
  }
}
function source({ cancel = () => {} } = {}) {
  let controller
  const cancellations = []
  const stream = new ReadableStream({
    start(value) { controller = value },
    cancel(reason) { cancellations.push(reason); return cancel(reason) },
  })
  return {
    stream, cancellations,
    async send(value) { controller.enqueue(typeof value === 'string' ? encoder.encode(value) : value); await drain() },
    async end() { controller.close(); await drain() },
    async error(error) { controller.error(error); await drain() },
  }
}
function harness(t, { fetchStream, responseFactory, streamOptions, headers } = {}) {
  const feed = source(streamOptions), timer = clock(), requests = [], statuses = [], errors = []
  const response = responseFactory?.(feed.stream) ?? new Response(feed.stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  })
  const close = subscribeBridgeStream({
    url: '/writing-desk/bridge/events', headers,
    fetchStream: (url, options) => {
      requests.push({ url, ...options })
      return fetchStream ? fetchStream(url, options) : Promise.resolve(response)
    },
    onStatus: status => statuses.push(status), onError: error => errors.push(error),
    setTimer: timer.setTimer, clearTimer: timer.clearTimer,
  })
  t.after(async () => { close(); await drain() })
  return { ...feed, ...timer, response, requests, statuses, errors, close }
}
const statusEvent = value => `event: status\ndata: ${JSON.stringify(value)}\n\n`

test('SSE请求沿现有URL和鉴权头，使用同源凭据并禁用缓存', async t => {
  const h = harness(t, { headers: { 'x-dsh-token': 'test-only' } })
  await drain()
  assert.equal(h.requests.length, 1)
  assert.equal(h.requests[0].url, '/writing-desk/bridge/events')
  assert.deepEqual(h.requests[0].headers, { 'x-dsh-token': 'test-only', accept: 'text/event-stream' })
  assert.equal(h.requests[0].credentials, 'same-origin')
  assert.equal(h.requests[0].cache, 'no-store')
  assert.equal(h.requests[0].signal.aborted, false)
  await h.send(statusEvent({ connected: true, lastSeen: 123 }))
  assert.deepEqual(h.statuses, [{ connected: true, lastSeen: 123 }])
  assert.deepEqual(h.errors, [])
})

test('真实字节流逐字节拆分UTF-8、CRLF、字段和多行JSON仍还原完整状态', async t => {
  const h = harness(t)
  const bytes = encoder.encode('\uFEFFevent: status\r\ndata: {"connected": true,\r\ndata: "label": "已连接 🖋️"}\r\n\r\n')
  for (const byte of bytes) await h.send(Uint8Array.of(byte))
  assert.deepEqual(h.statuses, [{ connected: true, label: '已连接 🖋️' }])
  assert.deepEqual(h.errors, [])
})

test('一次读取多个事件，兼容裸CR和无空格字段，未知事件与字段不泄漏状态', async t => {
  const h = harness(t)
  await h.send('id: 1\revent: other\rdata: {"connected":true}\r\revent:status\rdata:{"connected":false}\r\r'
    + ': keepalive\n\nevent: status\nretry: 1000\ndata: {"connected":true}\n\n')
  assert.deepEqual(h.statuses, [{ connected: false }, { connected: true }])
  assert.deepEqual(h.errors, [])
})

test('未结束的事件不提前通知，EOF报告断流而不是派发半个状态', async t => {
  const h = harness(t)
  await h.send('event: status\ndata: {"connected":true}\n')
  assert.deepEqual(h.statuses, [])
  await h.end()
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0].message, /Bridge stream closed/)
  assert.deepEqual(h.statuses, [])
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

for (const code of [401, 403, 500]) {
  test(`HTTP ${code}立即作为错误结束、取消响应体且不改走轮询`, async t => {
    const h = harness(t, { responseFactory: stream => new Response(stream, {
      status: code, headers: { 'content-type': 'text/event-stream' },
    }) })
    await drain()
    assert.equal(h.errors.length, 1)
    assert.ok(h.errors[0] instanceof Error)
    assert.equal(h.errors[0].status, code)
    assert.match(h.errors[0].message, /Bridge stream request failed/)
    assert.deepEqual(h.statuses, [])
    assert.equal(h.cancellations.length, 1)
    assert.equal(h.requests[0].signal.aborted, true)
    assert.equal(h.stream.locked, false)
    assert.equal(h.timers.size, 0)
    await h.advance(60000)
    assert.equal(h.requests.length, 1)
    assert.equal(h.errors.length, 1)
  })
}

for (const code of [401, 403]) {
  test(`HTTP ${code}响应体取消永不完成也必须立即通知鉴权错误`, async t => {
    const h = harness(t, {
      streamOptions: { cancel: () => new Promise(() => {}) },
      responseFactory: stream => new Response(stream, { status: code }),
    })
    await drain()
    assert.equal(h.cancellations.length, 1)
    assert.equal(h.errors.length, 1)
    assert.equal(h.errors[0].status, code)
    assert.match(h.errors[0].message, /Bridge stream request failed/)
    assert.equal(h.requests[0].signal.aborted, true)
    assert.equal(h.timers.size, 0)
  })
}

for (const contentType of ['application/json', 'text/event-stream-json', 'text/event-streamx']) {
  test(`拒绝非SSE响应类型 ${contentType}`, async t => {
    const h = harness(t, { responseFactory: stream => new Response(stream, {
      headers: { 'content-type': contentType },
    }) })
    await drain()
    assert.equal(h.errors.length, 1)
    assert.match(h.errors[0].message, /Bridge stream request failed/)
    assert.equal(h.cancellations.length, 1)
    assert.equal(h.stream.locked, false)
    assert.equal(h.timers.size, 0)
  })
}

test('缺少SSE类型或响应体不能保持未知连接资源', async t => {
  for (const responseFactory of [
    stream => new Response(stream),
    () => new Response(null, { headers: { 'content-type': 'text/event-stream' } }),
  ]) {
    const h = harness(t, { responseFactory })
    await drain()
    assert.equal(h.errors.length, 1)
    assert.ok(h.errors[0] instanceof Error)
    assert.equal(h.requests[0].signal.aborted, true)
    assert.equal(h.timers.size, 0)
  }
})

test('SSE媒体类型大小写及charset参数不影响合法推送', async t => {
  const h = harness(t, { responseFactory: stream => new Response(stream, {
    headers: { 'content-type': 'TEXT/EVENT-STREAM; charset=utf-8' },
  }) })
  await h.send(statusEvent({ connected: false }))
  assert.deepEqual(h.statuses, [{ connected: false }])
  assert.deepEqual(h.errors, [])
})

test('fetch网络错误保留原始Error且只通知一次', async t => {
  const error = new TypeError('network unavailable')
  const h = harness(t, { fetchStream: async () => { throw error } })
  await drain()
  assert.deepEqual(h.errors, [error])
  assert.equal(h.requests[0].signal.aborted, true)
  assert.equal(h.timers.size, 0)
  await h.advance(60000)
  assert.deepEqual(h.errors, [error])
  assert.equal(h.requests.length, 1)
})

test('无效JSON保留SyntaxError，后续同块状态不再通知并释放reader', async t => {
  const h = harness(t)
  await h.send('event: status\ndata: {broken}\n\n' + statusEvent({ connected: true }))
  assert.equal(h.errors.length, 1)
  assert.ok(h.errors[0] instanceof SyntaxError)
  assert.deepEqual(h.statuses, [])
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

for (const value of [null, true, [], {}, { connected: 'true' }, { connected: 1 }]) {
  test(`无效status ${JSON.stringify(value)}按错误关闭而不通知`, async t => {
    const h = harness(t)
    await h.send(statusEvent(value))
    assert.deepEqual(h.statuses, [])
    assert.equal(h.errors.length, 1)
    assert.match(h.errors[0].message, /Invalid bridge status/)
    assert.equal(h.cancellations.length, 1)
    assert.equal(h.stream.locked, false)
    assert.equal(h.timers.size, 0)
  })
}

test('unavailable立即失败，不依赖其data有效性，也不接受之后的旧状态', async t => {
  const h = harness(t)
  await h.send(statusEvent({ connected: true }))
  await h.send('event: unavailable\ndata: {invalid}\n\n' + statusEvent({ connected: false }))
  assert.deepEqual(h.statuses, [{ connected: true }])
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0].message, /Bridge status unavailable/)
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

test('读取错误保留原始Error、终止信号并释放已错误的reader', async t => {
  const h = harness(t)
  await h.send(statusEvent({ connected: true }))
  const error = new Error('stream read failed')
  await h.error(error)
  assert.deepEqual(h.errors, [error])
  assert.equal(h.requests[0].signal.aborted, true)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

test('fetch未完成也在首次3秒边界超时，晚返回响应只取消不通知', async t => {
  const pending = deferred()
  const h = harness(t, { fetchStream: () => pending.promise })
  await h.advance(2999)
  assert.deepEqual(h.errors, [])
  await h.advance(1)
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0].message, /Bridge initial status timed out/)
  assert.equal(h.requests[0].signal.aborted, true)
  pending.resolve(h.response); await drain()
  assert.deepEqual(h.statuses, [])
  assert.equal(h.errors.length, 1)
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

test('注释保活和不完整状态不能延后首次3秒快照期限', async t => {
  const h = harness(t)
  await h.advance(2000)
  await h.send(': keepalive\n\nevent: status\ndata: {"connected":true}\n')
  await h.advance(999)
  assert.deepEqual(h.errors, [])
  await h.advance(1)
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0].message, /Bridge initial status timed out/)
  assert.deepEqual(h.statuses, [])
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
})

test('首次状态撤销初始期限，空闲10秒才超时且只通知一次', async t => {
  const h = harness(t)
  await h.advance(2900)
  await h.send(statusEvent({ connected: false }))
  await h.advance(9999)
  assert.deepEqual(h.errors, [])
  await h.advance(1)
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0].message, /^Bridge stream timed out$/)
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.requests[0].signal.aborted, true)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
  await h.advance(30000)
  assert.equal(h.errors.length, 1)
})

test('注释保活只续活动期限不重复状态，长时间运行也不创建轮询请求', async t => {
  const h = harness(t)
  await h.send(statusEvent({ connected: true }))
  for (let n = 0; n < 24; n++) {
    await h.advance(5000)
    await h.send(': keepalive\n\n')
  }
  assert.deepEqual(h.statuses, [{ connected: true }])
  assert.deepEqual(h.errors, [])
  assert.equal(h.requests.length, 1)
  assert.equal(h.timers.size, 1)
  await h.advance(9999)
  assert.deepEqual(h.errors, [])
  await h.advance(1)
  assert.equal(h.errors.length, 1)
})

test('后续状态也会续活动期限', async t => {
  const h = harness(t)
  await h.send(statusEvent({ connected: true }))
  await h.advance(9000)
  await h.send(statusEvent({ connected: false }))
  await h.advance(9999)
  assert.deepEqual(h.errors, [])
  await h.advance(1)
  assert.equal(h.errors.length, 1)
  assert.deepEqual(h.statuses, [{ connected: true }, { connected: false }])
})

test('主动关闭幂等，abort和cancel一次，释放待读reader且不发断流错误', async t => {
  const h = harness(t)
  await h.send(statusEvent({ connected: true }))
  assert.equal(h.stream.locked, true)
  h.close(); h.close(); await drain()
  assert.equal(h.requests[0].signal.aborted, true)
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
  await h.advance(60000)
  assert.deepEqual(h.errors, [])
  assert.deepEqual(h.statuses, [{ connected: true }])
})

test('慢cancel不阻止主动关闭释放reader与所有timer', async t => {
  const cancellation = deferred()
  t.after(() => cancellation.resolve())
  const h = harness(t, { streamOptions: { cancel: () => cancellation.promise } })
  await h.send(statusEvent({ connected: false }))
  h.close(); await drain()
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.equal(h.timers.size, 0)
  assert.deepEqual(h.errors, [])
})

test('关闭发生在已排队读取之前，不接收晚状态或错误', async t => {
  const h = harness(t)
  await drain()
  const sending = h.send(statusEvent({ connected: true }))
  h.close(); await sending
  assert.deepEqual(h.statuses, [])
  assert.deepEqual(h.errors, [])
  assert.equal(h.stream.locked, false)
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.timers.size, 0)
})

test('fetch返回前主动关闭，晚响应被取消且不创建reader', async t => {
  const pending = deferred()
  const h = harness(t, { fetchStream: () => pending.promise })
  h.close()
  assert.equal(h.requests[0].signal.aborted, true)
  pending.resolve(h.response); await drain()
  assert.equal(h.cancellations.length, 1)
  assert.equal(h.stream.locked, false)
  assert.deepEqual(h.statuses, [])
  assert.deepEqual(h.errors, [])
  assert.equal(h.timers.size, 0)
})

test('fetch返回前主动关闭，晚拒绝不产生新通知', async t => {
  const pending = deferred()
  const h = harness(t, { fetchStream: () => pending.promise })
  h.close(); pending.reject(new Error('late network failure')); await drain()
  assert.deepEqual(h.statuses, [])
  assert.deepEqual(h.errors, [])
  assert.equal(h.timers.size, 0)
})

for (const text of [
  'event: status\ndata: ' + 'x'.repeat(65537),
  'event: status\n' + ('data: ' + 'x'.repeat(32768) + '\n').repeat(2),
]) {
  test('单行或多行超限事件有界失败，并释放传输资源', async t => {
    const h = harness(t)
    await h.send(text)
    assert.equal(h.errors.length, 1)
    assert.match(h.errors[0].message, /Bridge event too large/)
    assert.deepEqual(h.statuses, [])
    assert.equal(h.cancellations.length, 1)
    assert.equal(h.stream.locked, false)
    assert.equal(h.timers.size, 0)
  })
}
