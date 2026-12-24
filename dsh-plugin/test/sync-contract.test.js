import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bridgePaths, digestInbox, writeCatalog } from '../src/bridge.js'
import { createBridgeEvents } from '../src/bridge-events.js'
import host, { digestBridge } from '../src/host.js'
import { EXTENSION_ID, createCore, main, mailboxPaths, writeJsonAtomic } from '../native/helper.mjs'
import { Store } from '../src/store.js'

const root = await mkdtemp(join(tmpdir(), 'writing-desk-sync-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = root
const store = new Store(join(root, 'writing-desk'))

test.after(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await removeDir(root, { recursive: true, force: true })
})

function frame(value) {
  const body = Buffer.from(JSON.stringify(value))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  return Buffer.concat([header, body])
}

function helperSession(home) {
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
  const timers = {
    setInterval(fn) { const key = {}; callbacks.set(key, fn); return key },
    clearInterval(key) { callbacks.delete(key) },
  }
  const done = main({
    argv: [`chrome-extension://${EXTENSION_ID}/`],
    env: { DSH_HOME: home },
    input,
    timers,
    write(value) {
      messages.push(value)
      if (!value.event && response) { const resolve = response; response = null; resolve(value) }
    },
  })
  return {
    messages,
    send(value) {
      const reply = new Promise(resolve => { response = resolve })
      const item = { value: frame(value), done: false }
      if (waiting) { const resolve = waiting; waiting = null; resolve(item) }
      else queue.push(item)
      return reply
    },
    async tick() {
      for (const fn of callbacks.values()) await fn()
    },
    async close() {
      ended = true
      if (waiting) { const resolve = waiting; waiting = null; resolve({ done: true }) }
      await done
    },
  }
}

const removeDir = dir => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })

async function waitFor(check, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  return false
}

test('catalog 写入 items 真源，删除条目后 items 不再包含该 url', async () => {
  await store.mutate('同步测试卡片', (draft) => {
    draft.items.unshift({
      id: 'it_sync_a', kind: 'web', title: '同步 A', body: '正文 A', url: 'https://example.com/sync/a',
      tags: ['甲', '乙'], status: 'idea', personaIds: [], createdAt: new Date().toISOString(),
    })
    draft.items.unshift({
      id: 'it_sync_b', kind: 'web', title: '同步 B', body: '正文 B', url: 'https://example.com/sync/b',
      tags: ['乙'], status: 'idea', personaIds: [], createdAt: new Date().toISOString(),
    })
    return draft
  }, { undoable: false })

  assert.equal(await writeCatalog(store), true)
  const first = JSON.parse(await readFile(bridgePaths().catalog, 'utf8'))
  assert.deepEqual(first.items['https://example.com/sync/a'], { id: 'it_sync_a', tags: ['甲', '乙'] })
  assert.deepEqual(first.items['https://example.com/sync/b'], { id: 'it_sync_b', tags: ['乙'] })
  assert.equal(first.urls['https://example.com/sync/a'], 'it_sync_a')
  assert.ok(first.tags.includes('甲'))

  await store.mutate('删除同步卡片', (draft) => {
    draft.items = draft.items.filter(row => row.id !== 'it_sync_a')
    return draft
  }, { undoable: false })

  assert.equal(await writeCatalog(store), true)
  const second = JSON.parse(await readFile(bridgePaths().catalog, 'utf8'))
  assert.equal(second.items['https://example.com/sync/a'], undefined)
  assert.equal(second.urls['https://example.com/sync/a'], undefined)
  assert.deepEqual(second.items['https://example.com/sync/b'], { id: 'it_sync_b', tags: ['乙'] })
})

test('helper catalog 返回 items，坏条目被忽略', async () => {
  const home = join(root, 'helper-catalog')
  const paths = mailboxPaths({ DSH_HOME: home })
  await writeJsonAtomic(paths.catalog, {
    at: '2026-12-12T00:00:00.000Z',
    tags: ['甲'],
    urls: { 'https://example.com/a': 'it_a' },
    items: {
      'https://example.com/a': { id: 'it_a', tags: ['甲', '乙'] },
      'https://example.com/bad': { id: 42, tags: ['丢掉'] },
    },
  })
  const core = createCore({ paths })
  const catalog = await core.handlers.catalog()
  assert.equal(catalog.at, '2026-12-12T00:00:00.000Z')
  assert.deepEqual(catalog.urls, { 'https://example.com/a': 'it_a' })
  assert.deepEqual(catalog.items, { 'https://example.com/a': { id: 'it_a', tags: ['甲', '乙'] } })
})

test('helper tags 校验 http(s) 与去重短标签，原子写窄通道', async () => {
  const home = join(root, 'helper-tags')
  const paths = mailboxPaths({ DSH_HOME: home })
  const core = createCore({ paths })

  assert.deepEqual(await core.handlers.tags({
    operationId: 'tag-1', url: 'https://example.com/a', tags: ['甲', '乙', '甲'],
  }), { ok: true, queued: true })
  const saved = JSON.parse(await readFile(join(paths.inbox, 'tags-tag-1.json'), 'utf8'))
  assert.deepEqual(saved, { operationId: 'tag-1', url: 'https://example.com/a', tags: ['甲', '乙'] })
  assert.deepEqual(await readdir(paths.inbox), ['tags-tag-1.json'])

  assert.equal((await core.handlers.tags({ operationId: 'tag-2', url: 'file:///etc/passwd', tags: [] })).ok, false)
  assert.equal((await core.handlers.tags({
    operationId: 'tag-3', url: 'https://example.com/a',
    tags: Array.from({ length: 13 }, (_, index) => `t${index}`),
  })).ok, false)
  assert.equal((await core.handlers.tags({ operationId: '../bad', url: 'https://example.com/a', tags: [] })).ok, false)
  assert.deepEqual(await readdir(paths.inbox), ['tags-tag-1.json'])
})

test('标签投递只改 tags，不覆盖标题正文等正文，回执带 itemId', async () => {
  await store.mutate('标签目标卡片', (draft) => {
    draft.items.unshift({
      id: 'it_sync_tagged', kind: 'web', title: '原标题', body: '原正文', source: '原来源',
      url: 'https://example.com/sync/tagged', tags: ['旧标签'], status: 'idea', personaIds: [], createdAt: new Date().toISOString(),
    })
    return draft
  }, { undoable: false })
  const paths = bridgePaths()
  await mkdir(paths.inbox, { recursive: true })
  await writeFile(join(paths.inbox, 'tags-tag-op-1.json'), JSON.stringify({
    operationId: 'tag-op-1', url: 'https://example.com/sync/tagged', tags: ['新甲', '新乙'],
  }))

  const result = await digestInbox(store, store.filesDir)
  assert.equal(result.updated, 1)
  const item = (await store.read()).items.find(row => row.id === 'it_sync_tagged')
  assert.equal(item.title, '原标题')
  assert.equal(item.body, '原正文')
  assert.equal(item.source, '原来源')
  assert.deepEqual(item.tags, ['新甲', '新乙'])
  const receipt = JSON.parse(await readFile(join(paths.receipts, 'tags-tag-op-1.json'), 'utf8'))
  assert.equal(receipt.ok, true)
  assert.equal(receipt.itemId, 'it_sync_tagged')
  assert.equal(receipt.operationId, 'tag-op-1')
})

test('标签投递找不到条目时回执 item-not-found，不新建卡片', async () => {
  const paths = bridgePaths()
  await mkdir(paths.inbox, { recursive: true })
  await writeFile(join(paths.inbox, 'tags-tag-miss-1.json'), JSON.stringify({
    operationId: 'tag-miss-1', url: 'https://example.com/sync/missing', tags: ['甲'],
  }))

  const result = await digestInbox(store, store.filesDir)
  assert.equal(result.failed, 1)
  const receipt = JSON.parse(await readFile(join(paths.receipts, 'tags-tag-miss-1.json'), 'utf8'))
  assert.equal(receipt.ok, false)
  assert.equal(receipt.error, 'item-not-found')
  assert.ok(!(await store.read()).items.some(row => row.url === 'https://example.com/sync/missing'))
})

test('helper 长连接在 catalog.at 变化时推 catalog-changed', { timeout: 30_000 }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-sync-helper-'))
  const paths = mailboxPaths({ DSH_HOME: home })
  await mkdir(paths.root, { recursive: true })
  await writeJsonAtomic(paths.catalog, { at: '2026-12-12T00:00:00.000Z', tags: [], urls: {}, items: {} })
  const session = helperSession(home)
  try {
    assert.equal((await session.send({ method: 'connect' })).connected, true)
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.deepEqual(session.messages.filter(value => value.event === 'catalog-changed'), [])

    await writeJsonAtomic(paths.catalog, { at: '2026-12-12T00:00:01.000Z', tags: [], urls: {}, items: {} })
    await session.tick()
    const changes = session.messages.filter(value => value.event === 'catalog-changed')
    assert.deepEqual(changes.at(-1), { event: 'catalog-changed', at: '2026-12-12T00:00:01.000Z' })
  } finally {
    await session.close()
    await removeDir(home, { recursive: true, force: true })
  }
})

test('投递箱落盘后立即消化，不等 3 秒定时器', { timeout: 5000 }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-sync-digest-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const effects = []
  host.apply({
    provide() {},
    get() { return undefined },
    effect(factory, label) { effects.push({ factory, label }) },
    webServer: { register() { return () => {} } },
  })
  const dispose = effects.find(effect => effect.label === '@jspi-fu/dsh-writing-desk: bridge inbox watch').factory()
  try {
    const paths = bridgePaths()
    assert.ok(await waitFor(async () => {
      try {
        await readFile(paths.heartbeat)
        return true
      } catch {
        return false
      }
    }, 1000))
    await writeFile(join(paths.inbox, 'import-latency-1.json'), JSON.stringify({
      operationId: 'latency-1', url: 'https://example.com/sync/latency/1', title: '延迟验收卡片', body: '正文',
    }))
    const visible = await waitFor(async () => {
      try {
        const receipt = JSON.parse(await readFile(join(paths.receipts, 'import-latency-1.json'), 'utf8'))
        const state = await new Store(join(home, 'writing-desk')).read()
        return receipt.ok === true && state.items.some(row => row.title === '延迟验收卡片')
      } catch {
        return false
      }
    }, 1500)
    assert.ok(visible, '投递箱落盘后 1.5 秒内必须完成消化并写回执')
  } finally {
    dispose()
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    await removeDir(home, { recursive: true, force: true })
  }
})

function hostApplier() {
  const services = new Map()
  const effects = []
  host.apply({
    provide(name, value) { services.set(name, value) },
    get() { return undefined },
    effect(factory, label) { effects.push({ factory, label }) },
    webServer: { register() { return () => {} } },
  })
  return { services, effects }
}

test('host 的 mutate 包装把结果 state 直接交给 catalog，不再二次读盘', async () => {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-sync-mutate-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { services } = hostApplier()
    const deskStore = services.get('writingDesk').store
    await deskStore.read()
    let reads = 0
    const original = deskStore.read.bind(deskStore)
    deskStore.read = () => { reads += 1; return original() }
    await deskStore.mutate('操作', draft => ({ state: draft }), { undoable: false })
    assert.equal(reads, 0)
    await deskStore.mutate('回执', () => ({ id: 'it_x' }), { undoable: false })
    assert.equal(reads, 1)
  } finally {
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    await removeDir(home, { recursive: true, force: true })
  }
})

test('host 投递箱兜底定时器放宽到 15 秒', () => {
  const original = globalThis.setInterval
  const intervals = []
  globalThis.setInterval = (fn, ms) => { intervals.push(ms); return { unref() {} } }
  try {
    const { effects } = hostApplier()
    effects.find(effect => effect.label === '@jspi-fu/dsh-writing-desk: bridge digest timer').factory()
    assert.deepEqual(intervals, [15_000])
  } finally {
    globalThis.setInterval = original
  }
})

test('空闲消化不重写目录，投递箱真出东西才写', { timeout: 10_000 }, async () => {
  const desk = { settings: { read: async () => ({ autoArchive: true }) } }
  await store.mutate('目录空闲卡片', (draft) => {
    draft.items.unshift({
      id: 'it_idle', kind: 'web', title: '空闲', body: '正文', url: 'https://example.com/sync/idle',
      tags: ['空闲'], status: 'idea', personaIds: [], createdAt: new Date().toISOString(),
    })
    return draft
  }, { undoable: false })
  await digestBridge(store, desk)
  const primed = (await stat(bridgePaths().catalog)).mtimeMs

  await new Promise(resolve => setTimeout(resolve, 30))
  await digestBridge(store, desk)
  assert.equal((await stat(bridgePaths().catalog)).mtimeMs, primed, '空投递箱不应重写目录')

  await mkdir(bridgePaths().inbox, { recursive: true })
  await writeFile(join(bridgePaths().inbox, 'import-idle-1.json'), JSON.stringify({
    operationId: 'idle-1', url: 'https://example.com/sync/idle/captured', title: '真收录', body: '正文',
  }))
  await digestBridge(store, desk)
  const after = JSON.parse(await readFile(bridgePaths().catalog, 'utf8'))
  assert.equal(after.items['https://example.com/sync/idle/captured']?.id !== undefined, true, '真收录后目录要有新条目')
  assert.ok((await stat(bridgePaths().catalog)).mtimeMs > primed, '真收录后目录要重写')
})

test('catalog 落盘让 bridge/events 快照带上 catalogAt 并推送 status', { timeout: 5000 }, async () => {  const home = await mkdtemp(join(tmpdir(), 'writing-desk-sync-events-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const paths = bridgePaths()
  for (const directory of [paths.connections, paths.inbox, paths.outbox, paths.receipts]) await mkdir(directory, { recursive: true })
  const events = createBridgeEvents()
  const seen = []
  const stop = events.subscribe(event => seen.push(event))
  try {
    assert.ok(await waitFor(() => seen.some(event => event.type === 'status')))
    await new Promise(resolve => setTimeout(resolve, 50))
    const at = '2026-12-12T01:00:00.000Z'
    await writeJsonAtomic(paths.catalog, { at, tags: [], urls: {}, items: {} })
    assert.ok(await waitFor(() => seen.some(event => event.type === 'status' && event.data.catalogAt === at)), 'catalog.json 落盘必须经 SSE 推送新的 status')
  } finally {
    stop()
    events.close()
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    await removeDir(home, { recursive: true, force: true })
  }
})
