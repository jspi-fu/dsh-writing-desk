import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bridgePaths, digestReceipts } from '../src/bridge.js'
import { applyOps } from '../src/ops.js'
import { buildSeed } from '../src/seed.js'
import { Store } from '../src/store.js'
import hostPlugin from '../src/host.js'
import { currentSnapshot, workOfId } from '../src/work.js'

const now = new Date('2026-12-13T10:00:00Z')

function hostCtx() {
  let handler = null
  const services = new Map()
  const ctx = {
    get: name => services.get(name),
    provide: (name, value) => services.set(name, value),
    effect: (fn, name) => { if (name?.includes('routes')) fn() },
    webServer: { register: options => { handler = options.handler } },
  }
  hostPlugin.apply(ctx)
  const call = (path, method, body) => new Promise(resolve => {
    const res = { statusCode: 0, headersSent: false, setHeader() {}, end: out => resolve({ status: res.statusCode, body: out ? JSON.parse(out) : null }) }
    const req = { url: `/writing-desk/${path}`, method, headers: { 'sec-fetch-site': 'same-origin' } }
    if (body !== undefined) req[Symbol.asyncIterator] = function* () { yield Buffer.from(JSON.stringify(body)) }
    handler(req, res, { principal: { kind: 'owner' } })
  })
  return { post: (path, body) => call(path, 'POST', body) }
}

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-variant-dispatch-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const root = join(dir, 'writing-desk')
  await mkdir(join(root, 'files'), { recursive: true })
  const state = buildSeed(now)
  const { receipts } = applyOps(state, [{ op: 'create_work', itemIds: ['seed_2'] }])
  const workId = receipts[0].target
  applyOps(state, [{ op: 'update_work', id: workId, rev: 0, title: '通用稿 v1', article: '通用稿内容' }])
  await writeFile(join(root, 'state.json'), JSON.stringify(state))
  return {
    dir,
    root,
    workId,
    restore() {
      if (previousHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousHome
    },
  }
}

async function stateOf(home) {
  return JSON.parse(await readFile(join(home.root, 'state.json'), 'utf8'))
}

async function workOf(home) {
  return workOfId(await stateOf(home), home.workId)
}

test('work dispatch uses the selected draft and the work-wide sequence, not cross-draft rev', async () => {
  const home = await fixture()
  try {
    const { post } = hostCtx()
    await post('settings', { exportDir: join(home.dir, 'out') })
    let work = await workOf(home)
    const created = await post('ops', { ops: [{ op: 'create_work_variant', id: home.workId, draftId: 'zhihu', sourceRev: work.current.rev }] })
    assert.deepEqual(created.body.errors, [])
    for (let index = 0; index < 5; index++) {
      work = await workOf(home)
      const update = await post('ops', { ops: [{ op: 'update_work', id: home.workId, rev: work.current.rev, article: `通用稿内容 ${index}` }] })
      assert.deepEqual(update.body.errors, [])
    }
    work = await workOf(home)
    const variantUpdate = await post('ops', { ops: [{ op: 'update_work', id: home.workId, draftId: 'zhihu', rev: 0, title: '知乎稿', article: '知乎稿内容' }] })
    assert.deepEqual(variantUpdate.body.errors, [])
    work = await workOf(home)
    assert.ok(work.current.rev > work.variants.zhihu.current.rev)

    const generalExport = await post('work/export', { id: home.workId, draftId: 'general' })
    const variantExport = await post('work/export', { id: home.workId, draftId: 'zhihu' })
    assert.equal(generalExport.status, 200)
    assert.equal(variantExport.status, 200)
    assert.notEqual(generalExport.body.dir, variantExport.body.dir)
    assert.match(await readFile(generalExport.body.articlePath, 'utf8'), /通用稿内容 4/)
    assert.match(await readFile(variantExport.body.articlePath, 'utf8'), /知乎稿内容/)

    const first = await post('work/dispatch', {
      id: home.workId,
      draftId: 'general',
      platforms: ['zhihu'],
      snapshot: currentSnapshot({ ...work.current, draftId: 'general' }),
    })
    assert.equal(first.status, 200)
    assert.equal(first.body.dispatchSequence, 1)
    const secondWork = await workOf(home)
    const second = await post('work/dispatch', {
      id: home.workId,
      draftId: 'zhihu',
      platforms: ['zhihu'],
      snapshot: currentSnapshot({ ...secondWork.variants.zhihu.current, draftId: 'zhihu' }),
    })
    assert.equal(second.status, 200)
    assert.equal(second.body.dispatchSequence, 2)
    assert.notEqual(first.body.dir, second.body.dir)
    assert.match(await readFile(join(first.body.dir, 'article.md'), 'utf8'), /通用稿内容 4/)
    assert.match(await readFile(join(second.body.dir, 'article.md'), 'utf8'), /知乎稿内容/)

    const outbox = join(home.dir, 'writing-desk', 'bridge', 'outbox')
    const taskFor = async operationId => {
      const names = await readdir(outbox)
      const taskName = names.find(name => name.includes(operationId) && name.endsWith('.json'))
      assert.ok(taskName)
      return JSON.parse(await readFile(join(outbox, taskName), 'utf8'))
    }
    const task1 = await taskFor(first.body.operationId)
    const task2 = await taskFor(second.body.operationId)
    assert.equal(task1.snapshot.draftId, 'general')
    assert.equal(task1.snapshot.dispatchSequence, 1)
    assert.equal(task2.snapshot.draftId, 'zhihu')
    assert.equal(task2.snapshot.dispatchSequence, 2)

    const paths = bridgePaths()
    await mkdir(paths.receipts, { recursive: true })
    const writeReceipt = async task => writeFile(join(paths.receipts, `dispatch-${task.operationId}.json`), JSON.stringify({
      operationId: task.operationId,
      itemId: home.workId,
      snapshot: task.snapshot,
      results: [{ platform: 'zhihu', ok: true, url: `https://example.com/${task.operationId}` }],
    }))
    await writeReceipt(task2)
    await digestReceipts(new Store(join(home.root)))
    await writeReceipt(task1)
    await digestReceipts(new Store(join(home.root)))
    const published = (await workOf(home)).publication.targets.zhihu
    assert.equal(published.dispatchSequence, 2)
    assert.equal(published.draftId, 'zhihu')
    assert.equal(published.rev, task2.snapshot.rev)
    assert.equal(published.snapshot.article, '知乎稿内容')
    assert.equal(published.publishedAt, (await workOf(home)).publication.targets.zhihu.publishedAt)
    const deleted = await post('ops', { ops: [{ op: 'delete_work_variant', id: home.workId, draftId: 'zhihu', rev: task2.snapshot.rev }] })
    assert.deepEqual(deleted.body.errors, [])
    const retained = await workOf(home)
    assert.equal(retained.variants.zhihu, undefined)
    assert.deepEqual(retained.publication.targets.zhihu, published)
    const changedReceipt = { ...task2, snapshot: { ...task2.snapshot, article: '回执重放改了内容' } }
    await writeReceipt(changedReceipt)
    await digestReceipts(new Store(join(home.root)))
    assert.equal((await workOf(home)).publication.targets.zhihu.snapshot.article, '知乎稿内容')
    assert.ok((await readdir(paths.receipts)).includes(`dispatch-${task2.operationId}.json.failed`))
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('snapshot revision/identity mismatch is rejected before reserving a sequence', async () => {
  const home = await fixture()
  try {
    const { post } = hostCtx()
    await post('settings', { exportDir: join(home.dir, 'out') })
    const work = await workOf(home)
    const wrongIdentity = await post('work/dispatch', {
      id: home.workId,
      draftId: 'general',
      platforms: ['zhihu'],
      snapshot: currentSnapshot({ ...work.current, draftId: 'zhihu' }),
    })
    assert.equal(wrongIdentity.status, 400)
    const wrongRevision = await post('work/dispatch', {
      id: home.workId,
      draftId: 'general',
      platforms: ['zhihu'],
      snapshot: currentSnapshot({ ...work.current, draftId: 'general', rev: work.current.rev + 1 }),
    })
    assert.equal(wrongRevision.status, 409)
    for (const patch of [{ article: '没有保存的正文' }, { contentRev: work.current.contentRev + 1 }]) {
      const result = await post('work/dispatch', {
        id: home.workId,
        draftId: 'general',
        platforms: ['zhihu'],
        snapshot: currentSnapshot({ ...work.current, draftId: 'general', ...patch }),
      })
      assert.equal(result.status, 409)
    }
    const missingDraft = await post('work/dispatch', { id: home.workId, draftId: 'zhihu', platforms: ['zhihu'] })
    assert.equal(missingDraft.status, 400)
    const after = await workOf(home)
    assert.equal(after.publication.nextDispatchSequence, undefined)
    assert.equal((await readdir(join(home.dir, 'writing-desk', 'bridge', 'outbox')).catch(() => [])).length, 0)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('legacy success without a snapshot never freezes the current draft', async () => {
  const home = await fixture()
  try {
    const { post } = hostCtx()
    const paths = bridgePaths()
    await mkdir(paths.receipts, { recursive: true })
    await writeFile(join(paths.receipts, 'dispatch-legacy-no-snapshot.json'), JSON.stringify({
      operationId: 'legacy-no-snapshot',
      itemId: home.workId,
      results: [{ platform: 'zhihu', ok: true, url: 'https://example.com/legacy' }],
    }))
    await digestReceipts(new Store(join(home.root)))
    await post('ops', { ops: [{ op: 'update_work', id: home.workId, rev: 1, article: '后来修改的稿件' }] })
    const work = await workOf(home)
    assert.equal(work.current.article, '后来修改的稿件')
    assert.equal(work.published, undefined)
    assert.equal(work.publication.targets?.zhihu?.snapshot, undefined)
    assert.ok(work.publication.targets.zhihu.publishedAt)
    assert.equal(work.publication.dispatches.at(-1).url, 'https://example.com/legacy')
    assert.ok(work.publication.publishedAt)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('成功回执缺正文仍保留可证明的稿件身份和序号，旧正文不能冒充最新成功', async () => {
  const home = await fixture()
  try {
    const paths = bridgePaths()
    await mkdir(paths.receipts, { recursive: true })
    const store = new Store(home.root)
    const writeReceipt = async (operationId, snapshot) => {
      await writeFile(join(paths.receipts, `dispatch-${operationId}.json`), JSON.stringify({
        operationId, itemId: home.workId, snapshot, results: [{ platform: 'zhihu', ok: true }],
      }))
      await digestReceipts(store)
    }
    await writeReceipt('complete-7', { draftId: 'general', dispatchSequence: 7, rev: 1, contentRev: 1, article: '第七次成功正文' })
    await writeReceipt('partial-8', { draftId: 'zhihu', dispatchSequence: 8, rev: 2 })
    let work = await workOf(home)
    assert.equal(work.publication.targets.zhihu.dispatchSequence, 8)
    assert.equal(work.publication.targets.zhihu.draftId, 'zhihu')
    assert.equal(work.publication.targets.zhihu.snapshot, undefined)
    assert.equal(work.publication.targets.zhihu.legacy, true)
    assert.equal(work.publication.dispatches.at(-1).draftId, 'zhihu')
    assert.equal(work.publication.dispatches.at(-1).dispatchSequence, 8)
    await writeReceipt('delayed-6', { draftId: 'general', dispatchSequence: 6, rev: 99, contentRev: 99, article: '迟到的旧正文' })
    work = await workOf(home)
    assert.equal(work.publication.targets.zhihu.dispatchSequence, 8)
    assert.equal(work.publication.targets.zhihu.snapshot, undefined)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})
