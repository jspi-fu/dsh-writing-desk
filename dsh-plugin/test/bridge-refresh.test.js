import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBridgeRefresh } from '../client/bridge-refresh.js'

const drain = async () => { for (let n = 0; n < 32; n++) await Promise.resolve() }
const encoder = new TextEncoder()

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
        time = next[1].at
        timers.delete(next[0])
        next[1].fn()
        await drain()
      }
      time = end
      await drain()
    },
  }
}

function source() {
  let controller
  const stream = new ReadableStream({ start(value) { controller = value } })
  return {
    stream,
    async send(value) { controller.enqueue(encoder.encode(value)); await drain() },
    async error(error) { controller.error(error); await drain() },
  }
}

const statusEvent = value => `event: status\ndata: ${JSON.stringify(value)}\n\n`
const sseResponse = stream => new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })

function harness(t, fetchStream) {
  const timer = clock()
  const requests = [], statuses = [], refreshes = [], errors = []
  const stop = createBridgeRefresh({
    url: '/writing-desk/bridge/events',
    headers: { 'x-writing-desk-lang': 'zh' },
    fetchStream(url, options) {
      requests.push({ url, options })
      return fetchStream(requests.length - 1, url, options)
    },
    onStatus: bridge => statuses.push(bridge),
    refresh: () => refreshes.push('refresh'),
    onError: error => errors.push(error),
    setTimer: timer.setTimer,
    clearTimer: timer.clearTimer,
  })
  t.after(() => { stop() })
  return { ...timer, requests, statuses, refreshes, errors, stop }
}

test('第一次流失败后按延迟重连，第二次连上后 onStatus 正常回调并触发刷新', { timeout: 5000 }, async t => {
  const second = source()
  let calls = 0
  const h = harness(t, async () => {
    calls += 1
    if (calls === 1) throw new TypeError('network unavailable')
    return sseResponse(second.stream)
  })
  await drain()
  assert.equal(h.requests.length, 1)
  assert.equal(h.errors.length, 1)
  assert.equal(h.statuses.length, 0)

  await h.advance(999)
  assert.equal(h.requests.length, 1, '1 秒延迟未到前不能重试')
  await h.advance(1)
  assert.equal(h.requests.length, 2)

  await second.send(statusEvent({ connected: true, catalogAt: '2026-12-12T00:00:00.000Z' }))
  assert.deepEqual(h.statuses, [{ connected: true, catalogAt: '2026-12-12T00:00:00.000Z' }])
  assert.equal(h.refreshes.length, 0)
  await h.advance(120)
  assert.equal(h.refreshes.length, 1)

  h.stop()
  assert.equal(h.timers.size, 0)
  await h.advance(60_000)
  assert.equal(h.requests.length, 2, '卸载后不能再重连')
})

test('连续失败按 1s、2s、5s 退避并封顶，卸载清空所有 timer', { timeout: 5000 }, async t => {
  const h = harness(t, async () => { throw new Error('down') })
  await drain()
  assert.equal(h.requests.length, 1)

  await h.advance(999)
  assert.equal(h.requests.length, 1)
  await h.advance(1)
  assert.equal(h.requests.length, 2)

  await h.advance(1_999)
  assert.equal(h.requests.length, 2)
  await h.advance(1)
  assert.equal(h.requests.length, 3)

  await h.advance(4_999)
  assert.equal(h.requests.length, 3)
  await h.advance(1)
  assert.equal(h.requests.length, 4)

  await h.advance(4_999)
  assert.equal(h.requests.length, 4)
  await h.advance(1)
  assert.equal(h.requests.length, 5)

  h.stop()
  assert.equal(h.timers.size, 0)
  await h.advance(60_000)
  assert.equal(h.requests.length, 5)
})

test('同一连接重复 catalogAt 不重复刷新，重连后的首帧即使修订号不变也刷新一次', { timeout: 5000 }, async t => {
  const feeds = [source(), source()]
  let calls = 0
  const h = harness(t, async () => {
    const feed = feeds[calls]
    calls += 1
    return sseResponse(feed.stream)
  })
  await drain()

  await feeds[0].send(statusEvent({ connected: true, catalogAt: '2026-12-12T00:00:00.000Z' }))
  await h.advance(120)
  assert.equal(h.refreshes.length, 1)

  await feeds[0].send(statusEvent({ connected: true, catalogAt: '2026-12-12T00:00:00.000Z' }))
  await h.advance(120)
  assert.equal(h.refreshes.length, 1, '同一连接同一修订号不能反复拉全量 state')

  await feeds[0].error(new Error('drop'))
  assert.equal(h.errors.length, 1)
  await h.advance(1_000)
  assert.equal(h.requests.length, 2)

  await feeds[1].send(statusEvent({ connected: true, catalogAt: '2026-12-12T00:00:00.000Z' }))
  await h.advance(120)
  assert.equal(h.refreshes.length, 2, '重连首帧必须补一次刷新，哪怕修订号与断线前相同')

  h.stop()
  assert.equal(h.timers.size, 0)
  await h.advance(60_000)
  assert.equal(h.requests.length, 2)
})
