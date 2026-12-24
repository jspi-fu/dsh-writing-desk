import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createBridgeEvents } from '../src/bridge-events.js'
import host, { serveBridgeEvents } from '../src/host.js'
import { subscribeBridgeStream } from '../client/bridge-stream.js'
import { writeJsonAtomic } from '../native/helper.mjs'

function source(initial) {
  const listeners = new Set()
  let released = 0
  return {
    subscribe(listener) { listeners.add(listener); if (initial) listener(initial); return () => { released++; listeners.delete(listener) } },
    emit(event) { for (const listener of [...listeners]) listener(event) },
    get size() { return listeners.size },
    get released() { return released },
  }
}

function wire({ initial, writeResult = true, writeError = false, subscribeError = false } = {}) {
  const req = new EventEmitter(), res = new EventEmitter(), events = source(initial)
  if (subscribeError) events.subscribe = () => { throw new Error('watch failed') }
  const chunks = [], headers = {}, timers = new Map()
  let sequence = 0
  Object.assign(res, {
    writableEnded: false, destroyed: false,
    setHeader(key, value) { headers[key] = value },
    flushHeaders() { this.headersSent = true },
    write(text) { if (writeError) throw new Error('write failed'); chunks.push(text); return writeResult },
    end() { this.writableEnded = true; this.emit('finish') },
    destroy() { this.destroyed = true; this.emit('close') },
  })
  const done = serveBridgeEvents(events, req, res, {
    setHeartbeat(fn, delay) { const id = ++sequence; timers.set(id, { fn, delay }); return id },
    clearHeartbeat(id) { timers.delete(id) },
  })
  return { req, res, events, chunks, headers, timers, done }
}

const status = connected => ({ type: 'status', data: { connected } })
const assertClean = h => {
  assert.equal(h.events.size, 0)
  assert.equal(h.timers.size, 0)
  assert.equal(h.req.eventNames().length, 0)
  assert.equal(h.res.eventNames().length, 0)
}

test('SSE发送真实换行的快照与变化，请求体close不关闭长响应', async () => {
  const h = wire({ initial: status(true) })
  assert.equal(h.headers['content-type'], 'text/event-stream; charset=utf-8')
  assert.equal(h.chunks[0], 'event: status\ndata: {"connected":true}\n\n')
  h.req.emit('close')
  assert.equal(h.events.size, 1)
  h.events.emit(status(false))
  assert.equal(h.chunks[1], 'event: status\ndata: {"connected":false}\n\n')
  h.res.emit('close'); await h.done
  assertClean(h)
})

test('同步unavailable订阅立即结束，不留下定时器或订阅', { timeout: 100 }, async () => {
  const h = wire({ initial: { type: 'unavailable', data: {} } })
  await h.done
  assert.deepEqual(h.chunks, ['event: unavailable\ndata: {}\n\n'])
  assert.equal(h.events.released, 1)
  assertClean(h)
})

test('5秒保活仅写SSE注释，关闭后取消所有监听和定时器', async () => {
  const h = wire({ initial: status(false) })
  assert.equal(h.timers.size, 1)
  const timer = [...h.timers.values()][0]
  assert.equal(timer.delay, 5000)
  timer.fn()
  assert.equal(h.chunks.at(-1), ': keepalive\n\n')
  h.res.emit('finish'); await h.done
  assertClean(h)
})

for (const reason of ['response-error', 'request-aborted', 'backpressure', 'write-error']) {
  test(`SSE ${reason} 及时释放资源且旧通知无效`, async () => {
    const h = wire({
      writeResult: reason !== 'backpressure',
      writeError: reason === 'write-error',
    })
    if (reason === 'response-error') h.res.emit('error', new Error('broken'))
    else if (reason === 'request-aborted') h.req.emit('aborted')
    else h.events.emit(status(true))
    await h.done
    const count = h.chunks.length
    h.events.emit(status(false))
    assert.equal(h.chunks.length, count)
    assert.equal(h.events.released, 1)
    assertClean(h)
  })
}

test('订阅抛错时关闭响应，不遗留监听与Promise', async () => {
  const h = wire({ subscribeError: true })
  await h.done
  assertClean(h)
})

test('没有 owner Peer 时在建立SSE订阅前拒绝403', async () => {
  for (const peer of [undefined, { principal: { kind: 'viewer' } }]) {
    let handler, body, provides = 0
    const effects = []
    const ctx = {
      get() { assert.fail('SSE 路由不再查询 Connection 认证') },
      provide() { provides++ },
      effect(factory, label) { effects.push({ factory, label }) },
      webServer: { register(route) { handler = route.handler; return () => {} } },
    }
    host.apply(ctx)
    effects.find(row => row.label === '@jspi-fu/dsh-writing-desk: /writing-desk routes').factory()
    const req = { method: 'GET', url: '/writing-desk/bridge/events', headers: {} }
    const res = { setHeader() {}, flushHeaders() { assert.fail('未授权请求不能开启 SSE') }, end(value) { body = value } }
    await handler(req, res, peer)
    assert.equal(res.statusCode, 403)
    assert.ok(JSON.parse(body).error)
    assert.equal(provides, 1)
    const dispose = effects.find(row => row.label === '@jspi-fu/dsh-writing-desk: bridge events')?.factory()
    assert.equal(typeof dispose, 'function')
    dispose()
  }
})

test('真实HTTP流与生产客户端互通，取消请求会撤销宿主订阅', { timeout: 5000 }, async t => {
  const events = source(status(true))
  let finish
  const finished = new Promise(resolve => { finish = resolve })
  const server = createServer((req, res) => { void serveBridgeEvents(events, req, res).then(finish) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let stop
  t.after(async () => {
    stop?.()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  const received = []
  let first, second, failure
  const initial = new Promise(resolve => { first = resolve })
  const changed = new Promise(resolve => { second = resolve })
  const failed = new Promise((_, reject) => { failure = reject })
  stop = subscribeBridgeStream({
    url: `http://127.0.0.1:${server.address().port}/writing-desk/bridge/events`,
    onStatus(value) { received.push(value); if (received.length === 1) first(); else second() },
    onError: failure,
  })
  await Promise.race([initial, failed])
  assert.equal(received[0].connected, true)
  events.emit(status(false))
  await Promise.race([changed, failed])
  assert.equal(received[1].connected, false)
  stop()
  await finished
  assert.equal(events.size, 0)
})

test('真实文件原子替换经宿主SSE推送到客户端，卸载时结束在途流', { timeout: 5000 }, async t => {
  const prefix = join(tmpdir(), 'writing-desk-sse-')
  const root = await mkdtemp(prefix)
  const paths = { root, connections: join(root, 'connections'), inbox: join(root, 'inbox'), outbox: join(root, 'outbox'), receipts: join(root, 'receipts'), pairing: join(root, 'native.json') }
  for (const path of [paths.connections, paths.inbox, paths.outbox, paths.receipts]) await mkdir(path)
  const file = join(paths.connections, 'session.json')
  await writeFile(file, JSON.stringify({ connected: true }))
  const events = createBridgeEvents({ paths, read: async () => ({ status: JSON.parse(await readFile(file, 'utf8')), expiresAt: null }) })
  let finish
  const finished = new Promise(resolve => { finish = resolve })
  const server = createServer((req, res) => { void serveBridgeEvents(events, req, res).then(finish) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let stop
  t.after(async () => {
    stop?.(); events.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    assert.ok(root.startsWith(prefix))
    await rm(root, { recursive: true, force: true })
  })
  let first, second, fail
  const initial = new Promise(resolve => { first = resolve })
  const changed = new Promise(resolve => { second = resolve })
  const unavailable = new Promise(resolve => { fail = resolve })
  stop = subscribeBridgeStream({
    url: `http://127.0.0.1:${server.address().port}/writing-desk/bridge/events`,
    onStatus(value) { if (value.connected) first(); else second() },
    onError: fail,
  })
  await Promise.race([initial, unavailable.then(error => { throw error })])
  await writeJsonAtomic(file, { connected: false })
  await Promise.race([changed, unavailable.then(error => { throw error })])
  events.close()
  assert.equal((await unavailable).message, 'Bridge status unavailable')
  await finished
  assert.equal(events.size, 0)
})
