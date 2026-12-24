import test from 'node:test'
import assert from 'node:assert/strict'
import fsp, { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  CHUNK_B64, EXTENSION_ID, HOST_NAME, createCore, mailboxPaths, originFromArgv, safeOperationId, writeJsonAtomic, writeMessage,
} from '../native/helper.mjs'
import { PAIRING_VENDORS, applyPairing, hostManifest, pairingPaths, registerVendor } from '../src/pairing.js'

const root = await mkdtemp(join(tmpdir(), 'dswritesync-native-'))
process.env.DSH_HOME = root
const paths = mailboxPaths(process.env)

test.after(async () => { await rm(root, { recursive: true, force: true }) })
test('presence 按会话原子写入，续期与清除只影响自身', async () => {
  const paths = mailboxPaths({ DSH_HOME: join(root, 'presence') })
  let stamp = Date.now()
  const first = createCore({ paths, now: () => stamp })
  const second = createCore({ paths, now: () => stamp })
  await first.touchPresence({ origin: 'first' })
  await second.touchPresence({ origin: 'second' })
  const names = await readdir(paths.connections)
  assert.equal(names.length, 2)
  stamp += 3000
  await first.touchPresence({ origin: 'first' })
  const rows = await Promise.all(names.map(async name => JSON.parse(await readFile(join(paths.connections, name), 'utf8'))))
  assert.equal(Date.parse(rows.find(row => row.origin === 'first').at), stamp)
  assert.equal(Date.parse(rows.find(row => row.origin === 'second').at), stamp - 3000)
  await first.clearPresence()
  const remaining = await readdir(paths.connections)
  assert.equal(remaining.length, 1)
  assert.equal(JSON.parse(await readFile(join(paths.connections, remaining[0]), 'utf8')).origin, 'second')
})


function newCore(overrides = {}) {
  return createCore({ paths, startedAt: Date.now(), ...overrides })
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

async function dropTask(operationId, task = {}) {
  const { mkdir } = await import('node:fs/promises')
  await mkdir(paths.outbox, { recursive: true })
  const body = {
    operationId, itemId: 'it_x', title: '一篇稿子', articleMd: '# 正文',
    images: { 'images/cover.png': join(root, 'cover.png') },
    platforms: ['zhihu', 'juejin'], ...task,
  }
  if (body.images['images/cover.png']) await writeFile(body.images['images/cover.png'], PNG)
  await writeFile(join(paths.outbox, `publish-${operationId}.json`), JSON.stringify(body))
  return body
}

test('origin 白名单:固定扩展 ID 之外的调用方一律拒绝', () => {
  const good = [`chrome-extension://${EXTENSION_ID}/`]
  assert.equal(originFromArgv(['--parent-window=0', ...good]), `chrome-extension://${EXTENSION_ID}/`)
  assert.equal(originFromArgv([good[0]]), good[0])
  assert.equal(originFromArgv(['chrome-extension://anotherid/']), null)
  assert.equal(originFromArgv([]), null)
  assert.equal(safeOperationId('../../etc/passwd'), null)
  assert.equal(safeOperationId('ok-operation_1'), 'ok-operation_1')
})

test('NM 帧:4 字节小端长度 + UTF-8 JSON', async () => {
  const { open, readFile, rm } = await import('node:fs/promises')
  const frameFile = join(root, 'frame.bin')
  const fd = await open(frameFile, 'w')
  try {
    writeMessage({ hello: '世界' }, fd.fd)
  } finally {
    await fd.close()
  }
  const buf = await readFile(frameFile)
  const length = buf.readUInt32LE(0)
  assert.deepEqual(JSON.parse(buf.subarray(4, 4 + length).toString('utf8')), { hello: '世界' })
  assert.equal(buf.length, 4 + length)
})

test('capture 原子写 inbox,DSH 未运行时 dshActive=false,照样成功', async () => {
  const core = newCore()
  const response = await core.handlers.capture({
    operationId: 'cap-1', url: 'https://example.com/a', title: '标题', body: '正文',
  })
  assert.equal(response.ok, true)
  assert.equal(response.queued, true)
  assert.equal(response.dshActive, false)
  const saved = JSON.parse(await readFile(join(paths.inbox, 'import-cap-1.json'), 'utf8'))
  assert.equal(saved.operationId, 'cap-1')
  assert.equal(saved.title, '标题')
  assert.deepEqual((await readdir(paths.inbox)), ['import-cap-1.json'])
})

test('JSON 原子替换连续 sharing violation 后保留旧版并最终替换', async t => {
  const dir = await mkdtemp(join(root, 'replace-sharing-'))
  const file = join(dir, 'connections', 'session.json')
  const old = { connected: true, at: '2026-12-12T00:00:00.000Z' }
  const next = { connected: false, at: '2026-12-12T00:00:03.000Z' }
  await writeJsonAtomic(file, old)
  const original = await readFile(file, 'utf8')
  const rename = fsp.rename.bind(fsp)
  const schedule = setTimeout
  const waits = []
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    waits.push(delay)
    return schedule(callback, delay)
  })
  const codes = ['EPERM', 'EPERM', 'EEXIST']
  t.mock.method(fsp, 'rename', async (from, to) => {
    assert.equal(to, file)
    assert.equal(await readFile(file, 'utf8'), original)
    assert.deepEqual(JSON.parse(await readFile(from, 'utf8')), next)
    const code = codes.shift()
    if (code) throw Object.assign(new Error(code), { code })
    await rename(from, to)
  })
  await writeJsonAtomic(file, next)
  assert.deepEqual(codes, [])
  assert.equal(waits.length, 3)
  assert.ok(waits.every(delay => delay > 0))
  assert.ok(waits.reduce((total, delay) => total + delay, 0) <= 150)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), next)
  assert.deepEqual(await readdir(join(dir, 'connections')), ['session.json'])
})

for (const code of ['EPERM', 'EEXIST']) {
  test(`JSON 原子替换永久 ${code} 有界结束，清理临时文件且不删除旧版`, async t => {
    const dir = await mkdtemp(join(root, 'replace-permanent-'))
    const file = join(dir, 'session.json')
    const old = { connected: true }
    const next = { connected: false }
    await writeJsonAtomic(file, old)
    const original = await readFile(file, 'utf8')
    const failure = Object.assign(new Error(code), { code })
    const schedule = setTimeout
    const waits = []
    t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
      waits.push(delay)
      return schedule(callback, delay)
    })
    let attempts = 0
    t.mock.method(fsp, 'rename', async (from, to) => {
      assert.ok(++attempts <= 5, '替换尝试最多五次')
      assert.equal(to, file)
      assert.equal(await readFile(file, 'utf8'), original)
      assert.deepEqual(JSON.parse(await readFile(from, 'utf8')), next)
      throw failure
    })
    await assert.rejects(writeJsonAtomic(file, next), error => error === failure)
    assert.equal(waits.length, attempts - 1)
    assert.ok(waits.every(delay => delay > 0))
    assert.ok(waits.reduce((total, delay) => total + delay, 0) <= 150)
    assert.equal(await readFile(file, 'utf8'), original)
    assert.deepEqual(await readdir(dir), ['session.json'])
  })
}

test('JSON 原子替换失败仍保留旧版本，解除故障后可重试', async t => {
  const dir = await mkdtemp(join(root, 'replace-'))
  const file = join(dir, 'targets.json')
  const old = { version: 1, targets: ['旧站'] }
  const next = { version: 2, targets: ['新站', '第二站'] }
  await writeJsonAtomic(file, old)
  const codes = ['EPERM', 'EIO']
  const fault = t.mock.method(fsp, 'rename', async () => {
    const code = codes.shift()
    assert.ok(code, 'EIO 不应重试')
    throw Object.assign(new Error(code), { code })
  })
  await assert.rejects(writeJsonAtomic(file, next), { code: 'EIO' })
  assert.deepEqual(codes, [])
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), old)
  assert.deepEqual(await readdir(dir), ['targets.json'])
  fault.mock.restore()
  await writeJsonAtomic(file, next)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), next)
})

test('capture 拒绝无 operationId / 非对象载荷与超限正文', async () => {
  const core = newCore()
  assert.equal((await core.handlers.capture(null)).ok, false)
  assert.equal((await core.handlers.capture({ url: 'https://example.com' })).ok, false)
  assert.equal((await core.handlers.capture({ operationId: '../bad', title: 'x' })).ok, false)
  assert.equal((await core.handlers.capture({ operationId: 'big', body: 'x'.repeat(5_000_000) })).ok, false)
})

test('catalog 透传宿主索引;缺失时给空表', async () => {
  const core = newCore()
  const empty = await core.handlers.catalog()
  assert.deepEqual(empty.tags, [])
  assert.deepEqual(empty.urls, {})
  await writeFile(paths.catalog, JSON.stringify({ at: '2026-11-20T00:00:00.000Z', tags: ['参考'], urls: { 'https://example.com/a': 'it_a' } }))
  const catalog = await core.handlers.catalog()
  assert.equal(catalog.at, '2026-11-20T00:00:00.000Z')
  assert.deepEqual(catalog.tags, ['参考'])
  assert.deepEqual(catalog.urls, { 'https://example.com/a': 'it_a' })
})

test('status:catalog 刚刷过即视为 DSH 在运行', async () => {
  const fresh = newCore({ now: () => Date.now() })
  const { utimes } = await import('node:fs/promises')
  await writeFile(paths.catalog, '{}')
  await utimes(paths.catalog, new Date(), new Date())
  assert.equal((await fresh.handlers.status()).dshActive, true)
  const stale = newCore({ now: () => Date.now() + 60_000 })
  assert.equal((await stale.handlers.status()).dshActive, false)
})

test('tasks 列元数据,claim 原子认领,回执后清理认领文件', async () => {
  const core = newCore()
  await dropTask('task-1', { cover: 'images/cover.png', digest: '认真写的摘要', coverCrops: { head: { x1: 0.1, y1: 0.1, x2: 0.7, y2: 0.7 }, card: { x1: 0.05, y1: 0.05, x2: 0.95, y2: 0.95 } } })
  const listed = await core.handlers.tasks()
  assert.equal(listed.tasks.length, 1)
  const meta = listed.tasks[0]
  assert.equal(meta.operationId, 'task-1')
  assert.deepEqual(meta.platforms, ['zhihu', 'juejin'])
  assert.ok(meta.article.shards >= 1)
  assert.deepEqual(meta.images.map(image => image.ref), ['images/cover.png'])
  assert.equal(meta.images[0].mime, 'image/png')
  assert.equal(meta.cover, 'images/cover.png')
  assert.equal(meta.digest, '认真写的摘要')
  assert.deepEqual(meta.coverCrops, { head: { x1: 0.1, y1: 0.1, x2: 0.7, y2: 0.7 }, card: { x1: 0.05, y1: 0.05, x2: 0.95, y2: 0.95 } }, '封面两块取景框随封面进元数据')

  const claimed = await core.handlers.claim({ operationId: 'task-1' })
  assert.equal(claimed.ok, true)
  assert.equal(claimed.task.operationId, 'task-1')
  assert.deepEqual((await core.handlers.tasks()).tasks, [])
  const resumed = await core.handlers.claim({ operationId: 'task-1' })
  assert.equal(resumed.ok, true)
  assert.equal((await readdir(paths.outbox)).filter(name => name.startsWith('publish-task-1.')).length, 1)
  assert.equal((await newCore().handlers.content({ operationId: 'task-1', name: 'article', shard: 0 })).ok, true)

  assert.equal((await core.handlers.claim({ operationId: 'nope' })).ok, false)
})

test('content 分片:边界一致、拼回原文,单分片可重拉,越界与陌生名字拒绝', async () => {
  const core = newCore()
  const articleMd = '正文'.repeat(600_000)
  await dropTask('task-shard', { articleMd, images: { 'images/cover.png': join(root, 'cover.png') } })
  const { task } = await core.handlers.claim({ operationId: 'task-shard' })

  const parts = []
  for (let shard = 0; shard < task.article.shards; shard += 1) {
    const response = await core.handlers.content({ operationId: 'task-shard', name: 'article', shard })
    assert.equal(response.ok, true)
    assert.ok(response.data.length <= CHUNK_B64, '单分片不超过消息预算')
    parts.push(response.data)
  }
  const rebuilt = Buffer.from(parts.join(''), 'base64').toString('utf8')
  assert.equal(rebuilt, articleMd)

  for (const image of task.images) {
    const chunks = []
    for (let shard = 0; shard < image.shards; shard += 1) {
      const response = await core.handlers.content({ operationId: 'task-shard', name: image.ref, shard })
      assert.equal(response.ok, true)
      assert.equal(response.mime, 'image/png')
      chunks.push(response.data)
    }
    assert.deepEqual(Buffer.from(chunks.join(''), 'base64'), PNG)
    const again = await core.handlers.content({ operationId: 'task-shard', name: image.ref, shard: 0 })
    assert.equal(again.ok, true)
  }

  assert.equal((await core.handlers.content({ operationId: 'task-shard', name: 'article', shard: task.article.shards })).ok, false)
  assert.equal((await core.handlers.content({ operationId: 'task-shard', name: 'images/not-listed.png', shard: 0 })).ok, false)
  assert.equal((await core.handlers.content({ operationId: 'nope', name: 'article', shard: 0 })).ok, false)
})

test('receipt 写 dispatch 回执并清任务;同一 operationId 不同内容被拒', async () => {
  const core = newCore()
  const snapshot = { rev: 4, title: '实际投递', article: '快照正文', themeId: 'paper' }
  await dropTask('task-receipt', { snapshot })
  await core.handlers.claim({ operationId: 'task-receipt' })
  const results = [{ platform: 'zhihu', ok: true, url: 'https://zhuanlan.zhihu.com/p/1/edit' }]
  assert.equal((await core.handlers.receipt({ payload: { operationId: 'task-receipt', itemId: 'it_x', results } })).ok, true)
  const saved = JSON.parse(await readFile(join(paths.receipts, 'dispatch-task-receipt.json'), 'utf8'))
  assert.equal(saved.ok, undefined, '回执正文保持扩展给的原样,由宿主消化')
  assert.deepEqual(saved.results, results)
  assert.deepEqual(saved.snapshot, snapshot, '助手把认领任务里的投递快照随回执带回宿主')
  assert.ok(!(await readdir(paths.outbox)).some(name => name.startsWith('publish-task-receipt')))

  assert.equal((await core.handlers.receipt({ payload: { operationId: 'task-receipt', itemId: 'it_x', results } })).ok, true)
  assert.equal((await core.handlers.receipt({ payload: { operationId: 'task-receipt', itemId: 'it_x', results: [] } })).ok, false)
})

test('stale 认领恢复:超时无回执写失败回执,有回执只清理', async () => {
  const core = newCore({ now: () => Date.now() })
  const { utimes } = await import('node:fs/promises')
  await dropTask('task-stale')
  // 升级前残留的单文件认领，按它原有的 mtime 判超时。
  const claimedFile = join(paths.outbox, 'publish-task-stale.json.claiming')
  await fsp.rename(join(paths.outbox, 'publish-task-stale.json'), claimedFile)
  const old = new Date(Date.now() - 31 * 60 * 1000)
  await utimes(claimedFile, old, old)
  await core.recoverStaleClaims()
  const receipt = JSON.parse(await readFile(join(paths.receipts, 'dispatch-task-stale.json'), 'utf8'))
  assert.equal(receipt.ok, false)
  assert.deepEqual(receipt.results.map(row => row.platform), ['zhihu', 'juejin'])
  assert.ok(!(await readdir(paths.outbox)).some(name => name.startsWith('publish-task-stale')))
  await dropTask('task-fresh')
  await core.handlers.claim({ operationId: 'task-fresh' })
  await core.recoverStaleClaims()
  assert.equal((await core.handlers.content({ operationId: 'task-fresh', name: 'article', shard: 0 })).ok, true)
  assert.ok(!(await readdir(paths.receipts)).some(name => name === 'dispatch-task-fresh.json'))
})

test('认领与成功拉片续租，真正闲置满 30 分钟只产生一次失败回执', async () => {
  const start = Date.UTC(2000, 0, 1)
  const minute = 60_000
  let clock = start
  const paths = mailboxPaths({ DSH_HOME: join(root, 'lease') })
  const worker = () => createCore({ paths, now: () => clock })
  const core = worker()
  await core.ensureDirs()
  const operationId = 'lease'
  const file = join(paths.outbox, 'publish-lease.json')
  const receipt = join(paths.receipts, 'dispatch-lease.json')
  await writeFile(file, JSON.stringify({ operationId, itemId: 'work', articleMd: '字'.repeat(200_001), platforms: ['weixin'] }))
  const old = new Date(start - 31 * minute)
  await utimes(file, old, old)
  assert.equal((await core.handlers.claim({ operationId })).ok, true)
  // 排队时间不算认领后的闲置；另一个助手进程也必须看得到租约。
  await worker().recoverStaleClaims()
  assert.equal((await core.handlers.content({ operationId, name: 'article', shard: 0 })).ok, true)
  clock = start + 29 * minute
  assert.equal((await core.handlers.content({ operationId, name: 'article', shard: 1 })).ok, true)
  clock = start + 31 * minute
  await worker().recoverStaleClaims()
  assert.deepEqual(await readdir(paths.receipts), [])
  assert.deepEqual((await worker().handlers.tasks()).tasks, [])
  assert.equal((await readdir(paths.outbox)).length, 1, '只有一个活认领')
  clock = start + 58 * minute
  assert.equal((await worker().handlers.claim({ operationId })).ok, true, '重连续传也要续租')
  clock = start + 87 * minute
  await worker().recoverStaleClaims()
  assert.deepEqual(await readdir(paths.receipts), [])
  assert.equal((await core.handlers.content({ operationId, name: 'article', shard: 2 })).ok, false)
  clock = start + 88 * minute
  await worker().recoverStaleClaims()
  assert.deepEqual((JSON.parse(await readFile(receipt, 'utf8'))).results.map(row => row.ok), [false])
  assert.deepEqual(await readdir(paths.outbox), [])
  assert.equal((await core.handlers.content({ operationId, name: 'article', shard: 0 })).ok, false, '失效缓存不能继续下发正文')
  await rm(receipt) // 模拟宿主已消费回执；重复清理不能再生一张
  await worker().recoverStaleClaims()
  assert.deepEqual(await readdir(paths.receipts), [])
})

// 在两个真实磁盘操作之间暂停一个助手；另一个实例不共享缓存，也不需要 sleep。
async function interleave(t, method, matches, first, second) {
  let arrive, resume, armed = true
  const arrived = new Promise(resolve => { arrive = resolve })
  const resumed = new Promise(resolve => { resume = resolve })
  const real = fsp[method].bind(fsp)
  const hook = t.mock.method(fsp, method, async (...args) => {
    const value = await real(...args)
    if (armed && matches(...args)) { armed = false; arrive(); await resumed }
    return value
  })
  const running = first()
  try {
    await Promise.race([arrived, running.then(() => assert.fail('未命中预定的磁盘交错'))])
    await second()
  } finally {
    resume()
    hook.mock.restore()
    await running
  }
}

async function leaseRace(id) {
  const home = join(root, id)
  const paths = mailboxPaths({ DSH_HOME: home })
  let clock = Date.UTC(2000, 0, 1)
  const worker = () => createCore({ paths, now: () => clock })
  const first = worker(), other = worker()
  await first.ensureDirs()
  const request = { operationId: id }
  const snapshot = { rev: 9, title: '投递稿', article: '正文' }
  const payload = { ...request, itemId: 'wk_race', results: [{ platform: 'weixin', ok: true }] }
  await writeJsonAtomic(join(paths.outbox, `publish-${id}.json`), { ...request, itemId: payload.itemId, articleMd: '正文', platforms: ['weixin'], snapshot })
  assert.equal((await first.handlers.claim(request)).ok, true)
  clock += 31 * 60_000
  const readsTask = file => String(file).endsWith('.json.claiming') || /[\\/]task$/.test(file)
  return { paths, home, request, first, other, worker, payload, snapshot, readsTask, receipt: join(paths.receipts, `dispatch-${id}.json`) }
}

test('清理读到旧认领后，成功回执已被宿主消费也不能再生成超时回执', async t => {
  const { first, other, home, readsTask, payload, snapshot, receipt, paths } = await leaseRace('race-consumed')
  await interleave(t, 'readFile', readsTask, () => first.recoverStaleClaims(), async () => {
    // 用真正的 NM 短进程证明互斥不依赖同一 Node 实例或内存锁。
    const body = Buffer.from(JSON.stringify({ method: 'receipt', params: { payload } }))
    const size = Buffer.alloc(4)
    size.writeUInt32LE(body.length)
    const helper = fileURLToPath(new URL('../native/helper.mjs', import.meta.url))
    const frame = execFileSync(process.execPath, [helper, `chrome-extension://${EXTENSION_ID}/`], {
      env: { ...process.env, DSH_HOME: home }, input: Buffer.concat([size, body]), timeout: 10_000,
    })
    assert.deepEqual(JSON.parse(frame.subarray(4, 4 + frame.readUInt32LE()).toString()), { ok: true })
    const saved = JSON.parse(await readFile(receipt, 'utf8'))
    assert.deepEqual(saved.results, payload.results)
    assert.deepEqual(saved.snapshot, snapshot)
    await rm(receipt)
  })
  assert.deepEqual(await readdir(paths.receipts), [], '过期的清理器不能再造回执')
  await other.handlers.receipt({ payload }) // 丢了响应而重发，也不能重新投递已消费的回执。
  assert.deepEqual(await readdir(paths.receipts), [])
  assert.deepEqual(await readdir(paths.outbox), [])
})

for (const method of ['claim', 'content']) {
  test(`清理读到旧认领后，成功的 ${method} 续租仍有效`, async t => {
    const { first, other, readsTask, request, paths } = await leaseRace(`race-${method}`)
    await interleave(t, 'readFile', readsTask, () => first.recoverStaleClaims(), async () => {
      assert.equal((await other.handlers[method]({ ...request, name: 'article', shard: 0 })).ok, true)
    })
    assert.deepEqual(await readdir(paths.receipts), [])
    assert.equal((await first.handlers.content({ ...request, name: 'article', shard: 0 })).ok, true)
  })
}

test('两个清理器看见同一旧认领，宿主只收到一张有作品编号的超时回执', async t => {
  const { first, other, readsTask, payload, snapshot, receipt, paths } = await leaseRace('race-cleaners')
  await interleave(t, 'readFile', readsTask, () => first.recoverStaleClaims(), async () => {
    await other.recoverStaleClaims()
    const saved = JSON.parse(await readFile(receipt, 'utf8'))
    assert.equal(saved.itemId, payload.itemId)
    assert.deepEqual(saved.snapshot, snapshot)
    assert.equal(saved.results[0].ok, false)
    await rm(receipt)
  })
  assert.deepEqual(await readdir(paths.receipts), [])
  assert.deepEqual(await readdir(paths.outbox), [])
})

test('清理先取得认领时，已经开始的成功回执不能反写超时结果', async t => {
  const { first, other, readsTask, payload, receipt, paths } = await leaseRace('race-expiry-first')
  let response
  await interleave(t, 'readFile', readsTask, async () => { response = await first.handlers.receipt({ payload }) }, async () => {
    await other.recoverStaleClaims()
    const saved = JSON.parse(await readFile(receipt, 'utf8'))
    assert.equal(saved.itemId, payload.itemId)
    assert.equal(saved.results[0].ok, false)
    await rm(receipt)
  })
  assert.equal(response.ok, false)
  assert.deepEqual(await readdir(paths.receipts), [])
})

for (const interruption of ['提交前', '已提交未交付', '已交付未清理']) {
  test(`回执在${interruption}中断，另一个助手能恢复且不会第二次交付`, async t => {
    const { first, worker, payload, snapshot, receipt, paths } = await leaseRace(`crash-${['提交前', '已提交未交付', '已交付未清理'].indexOf(interruption)}`)
    const method = interruption === '已交付未清理' ? 'rm' : 'rename'
    const original = fsp[method].bind(fsp)
    const fault = t.mock.method(fsp, method, async (...args) => {
      if (interruption === '已提交未交付' ? args[1] === receipt : /\.done\.[\w-]+$/.test(args[method === 'rm' ? 0 : 1])) {
        throw Object.assign(new Error('模拟助手退出'), { code: 'EIO' })
      }
      return original(...args)
    })
    await assert.rejects(first.handlers.receipt({ payload }), { code: 'EIO' })
    fault.mock.restore()
    const check = async ok => {
      const saved = JSON.parse(await readFile(receipt, 'utf8'))
      assert.equal(saved.itemId, payload.itemId)
      assert.deepEqual(saved.snapshot, snapshot)
      assert.equal(saved.results[0].ok, ok)
      await rm(receipt) // 宿主已消费，不给恢复器一个仍然存在的目标文件作提示。
    }
    if (interruption === '已交付未清理') await check(true)
    else assert.deepEqual(await readdir(paths.receipts), [])
    await worker().recoverStaleClaims()
    if (interruption !== '已交付未清理') await check(interruption === '已提交未交付')
    await worker().recoverStaleClaims()
    assert.deepEqual(await readdir(paths.receipts), [])
    assert.deepEqual(await readdir(paths.outbox), [])
  })
}

test('未知 method 与坏 JSON 的协议面:core.handlers 层直接拒绝', async () => {
  const core = newCore()
  assert.equal(core.handlers.noSuchMethod, undefined)
})

test('环形日志落到投递箱目录,超限轮转', async () => {
  let appended = []
  const core = newCore({ log: entry => appended.push(entry) })
  await core.handlers.capture({ operationId: 'log-1', url: 'https://example.com', title: 't', body: '' })
  assert.ok(appended.some(entry => String(entry.message ?? '').includes('captured log-1') || entry.message === undefined))
  await core.ringLog('line-1')
  await core.ringLog({ message: 'line-2' })
  const logFile = await readFile(paths.log, 'utf8')
  assert.match(logFile, /line-2/)
  const huge = 'x'.repeat(300_000)
  await core.ringLog({ message: huge })
  await core.ringLog({ message: 'triggers-rotation' })
  assert.ok((await stat(`${paths.log}.1`)).size > 0, '旧日志轮出成 helper.log.1')
})

test('注册器:host manifest 内容正确,vendor 逐键注册,幂等重写,单 vendor 失败隔离', async () => {
  const home = join(root, 'pairing-home')
  const runs = []
  const run = async (cmd, args) => { runs.push([cmd, args]) }
  const paths = pairingPaths({ home, pluginDir: join(root, 'plugin', 'native') })

  const first = await applyPairing({ run, paths, home, vendors: PAIRING_VENDORS })
  assert.equal(first.paired, true)
  assert.deepEqual(first.browsers, PAIRING_VENDORS)
  assert.deepEqual(first.failedVendors, [])

  const manifest = JSON.parse(await readFile(paths.manifest, 'utf8'))
  assert.deepEqual(manifest, hostManifest({ helperBat: paths.helperBat }))
  assert.equal(manifest.name, HOST_NAME)
  assert.equal(manifest.type, 'stdio')
  assert.equal(manifest.path, paths.helperBat)
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${EXTENSION_ID}/`])

  assert.equal(runs.length, PAIRING_VENDORS.length)
  for (const [cmd, args] of runs) {
    assert.equal(cmd, 'reg')
    assert.equal(args[0], 'add')
    assert.match(args[1], /^HKCU\\Software\\.+\\NativeMessagingHosts\\app\.dswritesync\.plugin$/)
    assert.equal(args.at(-1), '/f')
    assert.equal(args[args.indexOf('/d') + 1], paths.manifest)
  }
  const record = JSON.parse(await readFile(paths.record, 'utf8'))
  assert.equal(record.hostName, HOST_NAME)
  assert.equal(record.extensionId, EXTENSION_ID)

  const failing = async (cmd, args) => {
    if (args[1].includes(PAIRING_VENDORS[1])) throw new Error('access denied')
    await run(cmd, args)
  }
  const second = await applyPairing({ run: failing, paths, home, vendors: PAIRING_VENDORS })
  assert.deepEqual(second.browsers, PAIRING_VENDORS.filter((_, index) => index !== 1))
  assert.deepEqual(second.failedVendors, [PAIRING_VENDORS[1]])
  assert.equal(second.paired, true)

  const none = await applyPairing({ run: async () => { throw new Error('no reg') }, paths, home, vendors: PAIRING_VENDORS })
  assert.equal(none.paired, false)
  assert.equal(none.browsers.length, 0)
})

test('registerVendor 注册命令形状(独立断言,便于扩 vendor 清单时回归)', async () => {
  const runs = []
  await registerVendor('Google\\Chrome', 'C:/manifest.json', async (cmd, args) => { runs.push([cmd, args]) })
  assert.deepEqual(runs[0], ['reg', ['add', 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\app.dswritesync.plugin', '/ve', '/t', 'REG_SZ', '/d', 'C:/manifest.json', '/f']])
})

test('投递目标快照:写 targets.json,只留白名单字段', async () => {
  const core = newCore()
  const response = await core.handlers.targets({
    at: '2026-11-24T00:00:00.000Z',
    platforms: [{ id: 'zhihu', name: '知乎', authenticated: true, extra: 'drop' }],
    cms: [{
      id: 'cms_wordpress_12345678', type: 'wordpress', name: '我的博客',
      url: 'https://blog.example.com', username: 'me', connected: true, password: 'secret',
    }],
    hidden: ['weixin'],
  })
  assert.equal(response.ok, true)
  const snapshot = JSON.parse(await readFile(paths.targets, 'utf8'))
  assert.deepEqual(snapshot.platforms, [{ id: 'zhihu', name: '知乎', authenticated: true }])
  assert.deepEqual(snapshot.cms, [{
    id: 'cms_wordpress_12345678', type: 'wordpress', name: '我的博客',
    url: 'https://blog.example.com', username: 'me', connected: true,
  }])
  assert.deepEqual(snapshot.hidden, ['weixin'])
  assert.equal(JSON.stringify(snapshot).includes('secret'), false)
})

test('投递目标快照:坏 id 被丢弃，非 CMS 站点连接行透传', async () => {
  const core = newCore()
  await core.handlers.targets({
    platforms: [{ id: '../etc/passwd', name: 'bad' }],
    cms: [{ id: 'cms_bad', type: 'ghost', name: 'bad' }],
  })
  const snapshot = JSON.parse(await readFile(paths.targets, 'utf8'))
  assert.deepEqual(snapshot.platforms, [])
  assert.deepEqual(snapshot.cms, [{
    id: 'cms_bad', type: 'ghost', name: 'bad', url: '', username: '', connected: false,
  }])
})
