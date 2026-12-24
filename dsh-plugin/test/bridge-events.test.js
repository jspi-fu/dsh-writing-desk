import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createBridgeEvents } from '../src/bridge-events.js'
import { bridgePaths, bridgeStatus, bridgeStatusSnapshot } from '../src/bridge.js'

async function fixture(t, { directories = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'writing-desk-events-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const paths = bridgePaths()
  if (directories) {
    for (const path of [paths.root, paths.connections, paths.inbox, paths.outbox, paths.receipts]) await mkdir(path, { recursive: true })
  }
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(root, { recursive: true, force: true })
  })
  return { root, paths }
}

function watchHarness({ throwAt = Infinity } = {}) {
  const watchers = []
  let calls = 0
  const watchImpl = (path, options, listener) => {
    calls += 1
    if (calls === throwAt) throw new Error('watch denied')
    const watcher = new EventEmitter()
    watcher.path = path
    watcher.closed = false
    watcher.close = () => { watcher.closed = true; watcher.emit('close') }
    watcher.trigger = (event = 'change', filename = 'session.json') => listener(event, filename)
    watchers.push(watcher)
    return watcher
  }
  return { watchers, watchImpl, active: () => watchers.filter(watcher => !watcher.closed) }
}

function collect(events) {
  const values = []
  const waits = new Set()
  const unsubscribe = events.subscribe(event => {
    values.push(event)
    for (const waiter of [...waits]) {
      if (!waiter.predicate(event)) continue
      waits.delete(waiter)
      clearTimeout(waiter.timer)
      waiter.resolve(event)
    }
  })
  const next = (predicate = () => true, ms = 2000) => new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, timer: setTimeout(() => { waits.delete(waiter); reject(new Error('event timeout')) }, ms) }
    waits.add(waiter)
  })
  return { values, next, unsubscribe }
}

const tick = () => new Promise(resolve => setImmediate(resolve))
const status = marker => ({ connected: false, marker })

test('停止后尚未完成的读取不能向新订阅回放旧状态', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  const resolves = []
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: () => new Promise(resolve => resolves.push(resolve)) })
  t.after(() => events.close())
  const first = collect(events)
  await tick()
  assert.equal(resolves.length, 1)
  first.unsubscribe()
  const second = collect(events)
  await tick()
  assert.equal(resolves.length, 2, '重订阅不能被上一代未完成读取阻挡')
  resolves[0]({ status: status('old'), expiresAt: Date.now() + 15 })
  await tick()
  assert.deepEqual(second.values, [], '旧读取不能回调新订阅或安排过期读取')
  resolves[1]({ status: status('new'), expiresAt: null })
  await tick()
  assert.equal(second.values.at(-1)?.data.marker, 'new')
  second.unsubscribe()
  assert.equal(harness.active().length, 0)
})

test('部分 watcher 创建失败也释放已打开 watcher 并且只报告未知', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness({ throwAt: 2 })
  let reads = 0
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => { reads += 1; return { status: status('stale'), expiresAt: null } } })
  const seen = collect(events)
  await tick()
  assert.equal(harness.active().length, 0)
  assert.equal(events.size, 0)
  assert.deepEqual(seen.values.map(event => event.type), ['unavailable'])
  assert.equal(reads, 0)
  events.close()
})

test('dispose 关闭所有订阅，最后一个 listener 抛错也不留下观察者', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => ({ status: status('first'), expiresAt: null }) })
  const seen = collect(events)
  await tick()
  events.close()
  assert.equal(events.size, 0)
  assert.equal(harness.active().length, 0)
  assert.equal(seen.values.at(-1)?.type, 'unavailable')
  const late = collect(events)
  await tick()
  assert.deepEqual(late.values.map(event => event.type), ['unavailable'])
  assert.equal(events.size, 0)
  assert.equal(harness.active().length, 0)
  const throwing = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => ({ status: status('throw'), expiresAt: null }) })
  throwing.subscribe(() => { throw new Error('listener failed') })
  await tick()
  assert.equal(throwing.size, 0)
  assert.equal(harness.active().length, 0)
  throwing.close()
})

test('snapshot 的到期来自有效会话最大租约，不受 future 诊断时间影响', async t => {
  const { paths } = await fixture(t)
  const now = Date.now()
  await writeFile(join(paths.connections, 'old.json'), JSON.stringify({ at: new Date(now - 9000).toISOString() }))
  await writeFile(join(paths.connections, 'short.json'), JSON.stringify({ at: new Date(now - 2000).toISOString() }))
  await writeFile(join(paths.connections, 'long.json'), JSON.stringify({ at: new Date(now - 500).toISOString() }))
  await writeFile(join(paths.connections, 'future.json'), JSON.stringify({ at: new Date(now + 90_000).toISOString() }))
  await writeFile(paths.catalog, JSON.stringify({ at: '2026-12-12T00:00:00.000Z', tags: [], urls: {}, items: {} }))
  const snapshot = await bridgeStatusSnapshot({ now: () => now })
  assert.equal(snapshot.status.connected, true)
  assert.equal(snapshot.expiresAt, now + 8500)
  assert.equal(snapshot.catalogAt, '2026-12-12T00:00:00.000Z')
  assert.equal(snapshot.status.lastSeenAt, new Date(now + 90_000).toISOString(), 'GET 的诊断时间语义不改动')
  assert.deepEqual(snapshot.status, await bridgeStatus({ now: () => now }))
  assert.equal((await bridgeStatusSnapshot({ now: () => now + 8500 })).expiresAt, null)
})

test('catalogAt 按 mtime+size 缓存：指纹未变命中缓存，指纹变化后失效', async t => {
  const { paths } = await fixture(t)
  const firstAt = '2026-12-12T00:00:00.000Z'
  const secondAt = '2026-12-12T00:00:01.000Z'
  const body = at => JSON.stringify({ at, tags: [], urls: {}, items: {} })
  const pinned = new Date(firstAt)
  await writeFile(paths.catalog, body(firstAt))
  await utimes(paths.catalog, pinned, pinned)
  assert.equal((await bridgeStatusSnapshot()).catalogAt, firstAt)
  await writeFile(paths.catalog, body(secondAt))
  await utimes(paths.catalog, pinned, pinned)
  assert.equal((await bridgeStatusSnapshot()).catalogAt, firstAt, 'mtime+size 未变必须命中缓存')
  const moved = new Date('2026-12-12T00:00:02.000Z')
  await utimes(paths.catalog, moved, moved)
  assert.equal((await bridgeStatusSnapshot()).catalogAt, secondAt, 'mtime 变化必须重新解析')
})

test('一次性租约到期触发离线，时间推进本身不重复扫描状态', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let reads = 0
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => {
    reads += 1
    const connected = Date.now() < 9000
    return { status: { connected }, expiresAt: connected ? 9000 : null }
  } })
  t.after(() => events.close())
  const seen = collect(events)
  await tick()
  assert.equal(reads, 1)
  t.mock.timers.tick(8999)
  await tick()
  assert.equal(reads, 1)
  t.mock.timers.tick(1)
  await tick()
  assert.equal(reads, 2)
  assert.equal(seen.values.at(-1)?.data.connected, false)
  t.mock.timers.tick(60_000)
  await tick()
  assert.equal(reads, 2, '无文件事件和有效租约时不能定期读取')
  seen.unsubscribe()
  assert.equal(harness.active().length, 0)
})

test('无关祖先与 heartbeat 不读状态，catalog 落盘会重读，原子文件 rename 不重建全部 watcher', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  let reads = 0
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => ({ status: status(++reads), expiresAt: null }) })
  t.after(() => events.close())
  const seen = collect(events)
  await tick()
  const rootWatcher = harness.active().find(watcher => watcher.path === paths.root)
  const ancestorWatcher = harness.active().find(watcher => watcher.path === dirname(paths.root))
  rootWatcher.trigger('change', 'heartbeat')
  ancestorWatcher.trigger('rename', 'unrelated-folder')
  harness.active().find(watcher => watcher.path === paths.connections).trigger('rename', 'session.json.tmp')
  await tick()
  assert.equal(reads, 1, '未提交的临时文件不能触发读取旧租约')
  rootWatcher.trigger('rename', 'catalog.json')
  await tick()
  assert.equal(reads, 2, 'catalog 落盘要让墙面拿到新修订号')
  rootWatcher.trigger('rename', 'native.json')
  await tick()
  assert.equal(reads, 3)
  const count = harness.watchers.length
  harness.active().find(watcher => watcher.path === paths.connections).trigger('rename', 'session.json')
  await tick()
  assert.equal(reads, 4)
  assert.equal(harness.watchers.length, count)
  seen.unsubscribe()
})

test('读取途中到来的文件事件强制重读，不发布过时快照', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  const resolves = []
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: () => new Promise(resolve => resolves.push(resolve)) })
  t.after(() => events.close())
  const seen = collect(events)
  await tick()
  harness.active().find(watcher => watcher.path === paths.connections).trigger('change', 'session.json')
  resolves[0]({ status: status('old'), expiresAt: null })
  await tick()
  assert.equal(resolves.length, 2)
  assert.deepEqual(seen.values, [])
  resolves[1]({ status: status('latest'), expiresAt: null })
  await tick()
  assert.deepEqual(seen.values.map(event => event.data.marker), ['latest'])
  seen.unsubscribe()
})

test('watcher 错误或状态读取失败会撤销在线快照并关闭全部订阅', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  let broken = false
  const events = createBridgeEvents({ paths, watchImpl: harness.watchImpl, read: async () => {
    if (broken) throw new Error('read denied')
    return { status: { connected: true }, expiresAt: null }
  } })
  t.after(() => events.close())
  const seen = collect(events)
  await tick()
  assert.equal(seen.values.at(-1).data.connected, true)
  harness.active()[0].emit('error', new Error('watch failed'))
  assert.equal(seen.values.at(-1).type, 'unavailable')
  assert.equal(events.size, 0)
  assert.equal(harness.active().length, 0)
  broken = true
  const next = collect(events)
  await tick()
  assert.deepEqual(next.values.map(event => event.type), ['unavailable'])
  assert.equal(events.size, 0)
  assert.equal(harness.active().length, 0)
})

test('快照保留 GET 结构，并且配对、队列或会话读取故障不能伪装正常', async t => {
  const { paths } = await fixture(t)
  await mkdir(paths.pairing)
  await assert.rejects(bridgeStatusSnapshot())
  assert.equal((await bridgeStatus()).paired, false)
  await rm(paths.pairing, { recursive: true })
  await rm(paths.inbox, { recursive: true })
  await writeFile(paths.inbox, 'not a directory')
  await assert.rejects(bridgeStatusSnapshot())
  assert.equal((await bridgeStatus()).pending.inbox, 0)
  await rm(paths.inbox)
  await mkdir(paths.inbox)
  await writeFile(join(paths.connections, 'broken.json'), '{')
  await assert.rejects(bridgeStatusSnapshot())
  assert.equal((await bridgeStatus()).connected, false)
})

test('真实目录最初不存在时只观察祖先，不创建用户数据；之后原子写推送完整状态', async t => {
  const { root, paths } = await fixture(t, { directories: false })
  const events = createBridgeEvents()
  t.after(() => events.close())
  const seen = collect(events)
  const initial = await seen.next(event => event.type === 'status')
  assert.equal(initial.data.connected, false)
  assert.deepEqual(await readdir(root), [])
  const connected = seen.next(event => event.type === 'status' && event.data.connected)
  await mkdir(paths.connections, { recursive: true })
  await writeFile(join(paths.connections, 'first.tmp'), JSON.stringify({ at: new Date().toISOString() }))
  await rename(join(paths.connections, 'first.tmp'), join(paths.connections, 'first.json'))
  await connected
  const complete = seen.next(event => event.type === 'status' && event.data.paired && event.data.pending.outbox === 1)
  await mkdir(paths.outbox, { recursive: true })
  await writeFile(join(paths.root, 'native.tmp'), JSON.stringify({ supported: true, vendors: { Chrome: true }, extensionId: 'example' }))
  await rename(join(paths.root, 'native.tmp'), paths.pairing)
  await writeFile(join(paths.outbox, 'publish.tmp'), '{}')
  await rename(join(paths.outbox, 'publish.tmp'), join(paths.outbox, 'publish.json'))
  const delivered = await complete
  assert.equal(delivered.data.extensionId, 'example')
  assert.deepEqual(delivered.data.browsers, ['Chrome'])
  assert.deepEqual(Object.keys(delivered.data).sort(), ['paired', 'connected', 'lastSeenAt', 'extensionId', 'registeredAt', 'browsers', 'pending', 'catalogAt'].sort())
  seen.unsubscribe()
  assert.equal(events.size, 0)
})

test('真实多会话中只删除自己的租约，另一会话仍保持连接', async t => {
  const { paths } = await fixture(t)
  await writeFile(join(paths.connections, 'first.json'), JSON.stringify({ at: new Date().toISOString() }))
  await writeFile(join(paths.connections, 'second.json'), JSON.stringify({ at: new Date().toISOString() }))
  const events = createBridgeEvents()
  t.after(() => events.close())
  const seen = collect(events)
  await seen.next(event => event.type === 'status' && event.data.connected)
  const oneLeft = seen.next(event => event.type === 'status')
  await rm(join(paths.connections, 'first.json'))
  assert.equal((await oneLeft).data.connected, true)
  assert.deepEqual(await readdir(paths.connections), ['second.json'])
  const noneLeft = seen.next(event => event.type === 'status' && !event.data.connected)
  await rm(join(paths.connections, 'second.json'))
  await noneLeft
  seen.unsubscribe()
})

test('目录替换重挂新 inode，删除目录转离线，重建后再次接收事件', async t => {
  const { paths } = await fixture(t)
  const harness = watchHarness()
  const events = createBridgeEvents({ watchImpl: harness.watchImpl })
  t.after(() => events.close())
  const seen = collect(events)
  await seen.next(event => event.type === 'status')
  const original = harness.active().find(watcher => watcher.path === paths.connections)
  await rename(paths.connections, `${paths.connections}.old`)
  await mkdir(paths.connections)
  await writeFile(join(paths.connections, 'new.json'), JSON.stringify({ at: new Date().toISOString() }))
  const replaced = seen.next(event => event.type === 'status' && event.data.connected)
  harness.active().find(watcher => watcher.path === paths.root).trigger('rename', 'connections')
  await replaced
  assert.equal(original.closed, true)
  assert.notEqual(harness.active().find(watcher => watcher.path === paths.connections), original)
  await rm(paths.connections, { recursive: true })
  const deleted = seen.next(event => event.type === 'status' && !event.data.connected)
  harness.active().find(watcher => watcher.path === paths.root).trigger('rename', 'connections')
  await deleted
  assert.equal(harness.active().some(watcher => watcher.path === paths.connections), false)
  await mkdir(paths.connections)
  await writeFile(join(paths.connections, 'back.json'), JSON.stringify({ at: new Date().toISOString() }))
  const recreated = seen.next(event => event.type === 'status' && event.data.connected)
  harness.active().find(watcher => watcher.path === paths.root).trigger('rename', null)
  await recreated
  assert.equal(harness.active().some(watcher => watcher.path === paths.connections), true)
  seen.unsubscribe()
  assert.equal(harness.active().length, 0)
})

test('真实 bridge 目录删除后不会残留已连接，重连能监听替换后的目录', async t => {
  const { paths } = await fixture(t)
  await writeFile(join(paths.connections, 'before.json'), JSON.stringify({ at: new Date().toISOString() }))
  const events = createBridgeEvents()
  t.after(() => events.close())
  let seen = collect(events)
  await seen.next(event => event.type === 'status' && event.data.connected)
  const missing = seen.next(event => event.type === 'unavailable' || !event.data.connected)
  await rm(paths.root, { recursive: true })
  const removed = await missing
  if (removed.type === 'unavailable') {
    seen.unsubscribe()
    seen = collect(events)
    await seen.next(event => event.type === 'status' && !event.data.connected)
  }
  const restored = seen.next(event => event.type === 'status' && event.data.connected)
  await mkdir(paths.connections, { recursive: true })
  await writeFile(join(paths.connections, 'after.tmp'), JSON.stringify({ at: new Date().toISOString() }))
  await rename(join(paths.connections, 'after.tmp'), join(paths.connections, 'after.json'))
  await restored
  seen.unsubscribe()
  assert.equal(events.size, 0)
})
