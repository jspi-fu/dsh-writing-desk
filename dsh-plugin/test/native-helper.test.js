import test from 'node:test'
import assert from 'node:assert/strict'
import fsp, { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main, mailboxPaths, EXTENSION_ID } from '../native/helper.mjs'
import { bridgeStatus } from '../src/bridge.js'

function frame(value) {
  const body = Buffer.from(JSON.stringify(value))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  return Buffer.concat([header, body])
}

async function waitFor(check, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  return false
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'desk-native-liveness-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const sessions = []
  let stamp = Date.now()
  const now = () => stamp
  t.after(async () => {
    await Promise.all(sessions.map(session => session.close()))
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(root, { recursive: true, force: true })
  })
  function open({ watch } = {}) {
    const queue = []
    const callbacks = new Map()
    const messages = []
    let waiting = null
    let response = null
    let ended = false
    const input = {
      [Symbol.asyncIterator]() { return this },
      next() {
        if (queue.length) return Promise.resolve(queue.shift())
        if (ended) return Promise.resolve({ done: true })
        return new Promise(resolve => { waiting = resolve })
      },
    }
    function push(value) {
      const item = { value: frame(value), done: false }
      if (waiting) { const resolve = waiting; waiting = null; resolve(item) }
      else queue.push(item)
    }
    const timers = {
      setInterval(fn, ms) { const key = {}; callbacks.set(key, { fn, ms }); return key },
      clearInterval(key) { callbacks.delete(key) },
    }
    const done = main({
      argv: [`chrome-extension://${EXTENSION_ID}/`], env: { DSH_HOME: root }, input, now, timers,
      ...(watch ? { watch } : {}),
      write(value) {
        messages.push(value)
        if (!value.event && response) { const resolve = response; response = null; resolve(value) }
      },
    })
    const session = {
      messages,
      timerCount: () => callbacks.size,
      timerMs: () => [...callbacks.values()].map(timer => timer.ms),
      async send(value) {
        const reply = new Promise(resolve => { response = resolve })
        push(value)
        return reply
      },
      async tick(ms) {
        stamp += ms
        for (const timer of callbacks.values()) await timer.fn()
      },
      async close() {
        ended = true
        if (waiting) { const resolve = waiting; waiting = null; resolve({ done: true }) }
        await done
      },
    }
    sessions.push(session)
    return session
  }
  return { open, now, paths: mailboxPaths({ DSH_HOME: root }), status: () => bridgeStatus({ now }) }
}

test('停用扩展关闭真实 NM 输入流后不再显示已连接', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desk-native-liveness-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  try {
    const messages = []
    async function* input() { yield frame({ method: 'connect' }) }
    await main({ argv: [`chrome-extension://${EXTENSION_ID}/`], env: { DSH_HOME: root }, input: input(), write: value => messages.push(value) })
    assert.ok(messages.some(value => value.connected === true), '必须真正执行长连接握手')
    assert.equal((await bridgeStatus()).connected, false, '已结束的会话不能冒充当前已连接')
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(root, { recursive: true, force: true })
  }
})

test('connect ACK 完成前不启动事件扫描与心跳', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  const original = fsp.stat
  t.mock.method(fsp, 'stat', async (...args) => {
    if (args[0] === f.paths.heartbeat) {
      entered.resolve()
      await release.promise
      return { mtimeMs: f.now() }
    }
    return original(...args)
  })
  const session = f.open()
  const reply = session.send({ method: 'connect' })
  await entered.promise
  const beforeAckTimers = session.timerCount()
  release.resolve()
  assert.equal((await reply).connected, true)
  assert.equal(beforeAckTimers, 0, '握手回包之前不能有扫描事件抢先到达扩展')
  assert.equal(session.messages[0].connected, true)
  assert.equal(session.timerCount(), 2)
})

test('短请求不能伪造长会话在线', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const short = f.open()
  assert.equal((await short.send({ method: 'status' })).ok, true)
  assert.equal((await f.status()).connected, false)
  await short.close()
  assert.equal((await f.status()).connected, false)
})

test('多浏览器会话各自撤销，短请求与关闭一条不删除其他会话', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const first = f.open(), second = f.open()
  await Promise.all([first.send({ method: 'connect' }), second.send({ method: 'connect' })])
  assert.equal((await f.status()).connected, true)
  const short = f.open()
  await short.send({ method: 'status' })
  await short.close()
  assert.equal((await f.status()).connected, true)
  await first.close()
  assert.equal((await f.status()).connected, true)
  assert.equal((await readdir(f.paths.connections)).length, 1)
  await second.close()
  assert.equal((await f.status()).connected, false)
})

test('helper 自身定时器运行但扩展不响应，9秒即不再在线', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const session = f.open()
  await session.send({ method: 'connect' })
  for (let i = 0; i < 3; i++) await session.tick(3000)
  assert.ok(session.messages.some(value => value.event === 'heartbeat'), '必须运行真实长模式心跳计时器')
  assert.equal((await f.status()).connected, false, '助手还活着不代表扩展还在回话')
})

test('侧栏关闭仍持续响应真实心跳，跨越旧TTL保持健康，旧挑战不可重放续期', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const session = f.open()
  await session.send({ method: 'connect' })
  let challenge
  for (let i = 0; i < 24; i++) {
    await session.tick(3000)
    challenge = session.messages.filter(value => value.event === 'heartbeat').at(-1)?.challenge
    assert.equal(typeof challenge, 'string')
    assert.equal((await session.send({ method: 'heartbeat', params: { challenge } })).ok, true)
    assert.equal((await f.status()).connected, true)
  }
  await session.tick(9000)
  assert.equal((await session.send({ method: 'heartbeat', params: { challenge } })).ok, false)
  assert.equal((await f.status()).connected, false)
})

test('长连接由 outbox/receipts/catalog 的 watch 驱动扫描，兜底间隔 10 秒', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const watched = []
  const watch = (target, listener) => {
    watched.push({ target, listener })
    return { close() {} }
  }
  const session = f.open({ watch })
  await session.send({ method: 'connect' })
  assert.deepEqual(watched.map(row => row.target).sort(), [f.paths.outbox, f.paths.receipts, f.paths.root].sort())
  assert.deepEqual(session.timerMs().sort(), [3000, 10_000].sort())
  assert.ok(await waitFor(async () => {
    try { await fsp.stat(f.paths.outbox); return true } catch { return false }
  }))
  await new Promise(resolve => setTimeout(resolve, 100))

  await fsp.writeFile(join(f.paths.outbox, 'publish-watch-1.json'), '{}')
  watched.find(row => row.target === f.paths.outbox).listener('rename', 'publish-watch-1.json')
  assert.ok(await waitFor(() => session.messages.some(value => value.event === 'task-available')), 'outbox watch 事件必须触发扫描并推送 task-available')

  await fsp.writeFile(f.paths.catalog, JSON.stringify({ at: '2026-12-12T00:00:09.000Z', tags: [], urls: {}, items: {} }))
  watched.find(row => row.target === f.paths.root).listener('change', 'catalog.json')
  assert.ok(await waitFor(() => session.messages.some(value => value.event === 'catalog-changed' && value.at === '2026-12-12T00:00:09.000Z')), 'catalog watch 事件必须推送 catalog-changed')
})

test('watch 不可用时 10 秒兜底扫描仍能发现新任务', { timeout: 30_000 }, async t => {
  const f = await fixture(t)
  const session = f.open({ watch: () => { throw new Error('watch unavailable') } })
  await session.send({ method: 'connect' })
  await new Promise(resolve => setTimeout(resolve, 100))
  await fsp.writeFile(join(f.paths.outbox, 'publish-fallback-1.json'), '{}')
  assert.equal(session.messages.some(value => value.event === 'task-available'), false)
  await session.tick(10_000)
  assert.ok(session.messages.some(value => value.event === 'task-available'), '10 秒兜底必须保留 task-available 语义')
})
