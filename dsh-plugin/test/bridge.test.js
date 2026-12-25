import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { digestInbox, digestReceipts, bridgeStatus, touchHeartbeat, writePublishTask, writeCatalog, bridgePaths, normalizeCaptureUrl } from '../src/bridge.js'
import { CHUNK_B64, createCore } from '../native/helper.mjs'
import { BRIDGE_ADAPTERS, MAX_DISPATCH_TARGETS } from '../src/platforms.js'
import { applyOps } from '../src/ops.js'
import { Store } from '../src/store.js'

const root = await mkdtemp(join(tmpdir(), 'dswritesync-bridge-'))
process.env.DSH_HOME = root
const store = new Store(join(root, 'writing-desk'))

test.after(async () => { await rm(root, { recursive: true, force: true }) })

async function dropInbox(payload) {
  const paths = bridgePaths()
  await mkdir(paths.inbox, { recursive: true })
  const name = `import-${payload.operationId}.json`
  await writeFile(join(paths.inbox, name), JSON.stringify(payload))
  return name
}

test('采集投递落成灵感墙卡片,写回执,投递文件被消化掉', async () => {
  const operationId = 'test-import-1'
  await dropInbox({
    operationId,
    url: 'https://example.com/post/1',
    title: '一篇很好的文章',
    body: '正文节选'.repeat(10),
    siteName: '示例站',
    tags: ['参考', '研发'],
  })
  const result = await digestInbox(store, store.filesDir)
  assert.equal(result.imported, 1)
  const state = await store.read()
  const item = state.items.find(row => row.url === 'https://example.com/post/1')
  assert.ok(item, '灵感没有上墙')
  assert.equal(item.kind, 'web')
  assert.equal(item.title, '一篇很好的文章')
  assert.deepEqual(item.tags, ['参考', '研发'])
  const receipt = JSON.parse(await readFile(join(bridgePaths().receipts, `import-${operationId}.json`), 'utf8'))
  assert.equal(receipt.ok, true)
  assert.equal(receipt.itemId, item.id)
  assert.ok(!(await readdir(bridgePaths().inbox)).some(name => name === `import-${operationId}.json`), '投递文件应被消化掉')
})

test('采集正文超过旧 20000 字上限仍完整落库，且回执记忆不内联整段正文', async () => {
  const body = '正'.repeat(50_000)
  const operationId = 'test-import-long-body'
  await dropInbox({
    operationId,
    url: 'https://example.com/post/long',
    title: '长文',
    body,
  })
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const state = await store.read()
  const item = state.items.find(row => row.url === 'https://example.com/post/long')
  assert.equal(item.body, body)
  assert.ok(state.bridgeSeen[operationId].digest.length < 100, 'digest 应只存摘要哈希')
})

test('同一 operationId 重投不产生重复卡片(认领互斥 + 文件已消化)', async () => {
  const payload = {
    operationId: 'test-import-dup',
    url: 'https://example.com/post/dup',
    title: '重复投递',
    body: '',
  }
  await dropInbox(payload)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  await dropInbox(payload)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const state = await store.read()
  const hits = state.items.filter(row => row.url === 'https://example.com/post/dup')
  assert.equal(hits.length, 1)
})

test('replaceItemId 命中已有灵感时走 update_item,不新增卡片,回执带 replaced', async () => {
  const url = 'https://example.com/post/replace'
  const payload = {
    operationId: 'test-replace-base',
    url,
    title: '替换前',
    body: '旧正文',
    siteName: '示例站',
    tags: ['旧标签'],
  }
  await dropInbox(payload)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const before = (await store.read()).items.find(row => row.url === url)
  assert.ok(before, '替换目标没有先落库')

  const replace = {
    operationId: 'test-replace-go',
    replaceItemId: before.id,
    url,
    title: '替换后',
    body: '新正文',
    siteName: '新站',
    tags: ['新标签'],
  }
  await dropInbox(replace)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  let state = await store.read()
  const hits = state.items.filter(row => row.url === url)
  assert.equal(hits.length, 1, '替换不应新增第二条卡片')
  const item = hits[0]
  assert.equal(item.id, before.id, '替换必须写回原卡片')
  assert.equal(item.title, '替换后')
  assert.equal(item.body, '新正文')
  assert.deepEqual(item.tags, ['新标签'])
  assert.equal(item.source, '新站')
  let receipt = JSON.parse(await readFile(join(bridgePaths().receipts, 'import-test-replace-go.json'), 'utf8'))
  assert.equal(receipt.ok, true)
  assert.equal(receipt.itemId, before.id)
  assert.equal(receipt.replaced, true)

  await dropInbox(replace)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  state = await store.read()
  assert.equal(state.items.filter(row => row.url === url).length, 1)
  receipt = JSON.parse(await readFile(join(bridgePaths().receipts, 'import-test-replace-go.json'), 'utf8'))
  assert.equal(receipt.replay, true)
  assert.equal(receipt.itemId, before.id)
  assert.equal(receipt.replaced, true)
})

test('replaceItemId 指向不存在的灵感时退回 add_item', async () => {
  const url = 'https://example.com/post/replace-missing'
  const payload = {
    operationId: 'test-replace-missing',
    replaceItemId: 'it_not_there',
    url,
    title: '没有替换目标',
    body: '',
  }
  await dropInbox(payload)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const state = await store.read()
  const item = state.items.find(row => row.url === url)
  assert.ok(item, '目标不存在时应新增')
  const receipt = JSON.parse(await readFile(join(bridgePaths().receipts, 'import-test-replace-missing.json'), 'utf8'))
  assert.equal(receipt.ok, true)
  assert.equal(receipt.itemId, item.id)
  assert.ok(!receipt.replaced)
})

test('catalog 原子写出标签去重与 url 映射,结构未变跳过写', async () => {
  const state = await store.read()
  assert.equal(await writeCatalog(store), true)
  const first = JSON.parse(await readFile(bridgePaths().catalog, 'utf8'))
  assert.ok(!Number.isNaN(Date.parse(first.at)))
  const expectedTags = [...new Set(state.items.flatMap(row => Array.isArray(row.tags) ? row.tags : []))]
  assert.deepEqual(first.tags, expectedTags)
  const expectedUrls = Object.fromEntries(state.items
    .filter(row => typeof row.url === 'string' && row.url)
    .map(row => [row.url, row.id]))
  assert.deepEqual(first.urls, expectedUrls)

  assert.equal(await writeCatalog(store), false)
  assert.equal(JSON.parse(await readFile(bridgePaths().catalog, 'utf8')).at, first.at)

  await store.mutate('catalog fixture', (draft) => {
    draft.items.unshift({
      id: 'it_catalog', kind: 'web', title: 'catalog fixture', body: '正文',
      url: 'https://example.com/catalog', tags: ['新标签'], status: 'idea',
      personaIds: [], createdAt: new Date().toISOString(),
    })
    return draft
  }, { undoable: false })
  assert.equal(await writeCatalog(store), true)
  const next = JSON.parse(await readFile(bridgePaths().catalog, 'utf8'))
  assert.ok(next.tags.includes('新标签'))
  assert.equal(next.urls['https://example.com/catalog'], 'it_catalog')
})

test('writeCatalog 传入现成 state 时不再读盘，缺省才回退读一次', async () => {
  const state = await store.read()
  let reads = 0
  const counted = { read: async () => { reads += 1; return state } }
  await writeCatalog(counted, state)
  assert.equal(reads, 0)
  await writeCatalog(counted)
  assert.equal(reads, 1)
})

test('非 http(s) 链接被拒绝并写错误回执', async () => {
  const operationId = 'test-import-badurl'
  await dropInbox({ operationId, url: 'file:///etc/passwd', title: '越界' })
  const result = await digestInbox(store, store.filesDir)
  assert.equal(result.imported, 0)
  assert.equal(result.failed, 1)
  const receipt = JSON.parse(await readFile(join(bridgePaths().receipts, `import-${operationId}.json`), 'utf8'))
  assert.equal(receipt.ok, false)
  const state = await store.read()
  assert.ok(!state.items.some(row => row.title === '越界'))
})

test('data URI 封面落成 files 素材,media.src 指向本插件目录', async () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const operationId = 'test-import-cover'
  await dropInbox({
    operationId,
    url: 'https://example.com/post/cover',
    title: '带封面的采集',
    body: '',
    cover: `data:image/png;base64,${pixel.toString('base64')}`,
  })
  const result = await digestInbox(store, store.filesDir)
  assert.equal(result.imported, 1)
  const state = await store.read()
  const item = state.items.find(row => row.url === 'https://example.com/post/cover')
  assert.match(item.media.src, /^\/writing-desk\/files\/b[\w]+\.png$/)
  const file = await readFile(join(store.filesDir, item.media.src.split('/').pop()))
  assert.deepEqual(file, pixel)
})

test('发布任务写进 outbox,未知平台被过滤', async () => {
  const snapshot = { draftId: 'general', dispatchSequence: 3, rev: 3, contentRev: 3, title: '快照标题', article: '快照正文', themeId: 'paper' }
  const task = await writePublishTask({
    itemId: 'it_x',
    title: '一篇稿子',
    articleMd: '# 正文',
    images: { 'images/cover.jpg': join(root, 'cover.jpg') },
    platforms: ['zhihu', 'weixin', 'xiaohongshu', 'unknown-platform'],
    snapshot,
  })
  assert.match(task.file, /publish-[\w-]+\.json$/)
  const raw = JSON.parse(await readFile(task.file, 'utf8'))
  assert.deepEqual(raw.platforms, ['zhihu', 'weixin', 'xiaohongshu'])
  assert.equal(raw.itemId, 'it_x')
  assert.deepEqual(raw.snapshot, snapshot)

  const withCover = await writePublishTask({
    itemId: 'it_c',
    title: '带封面的稿',
    articleMd: '# 正文',
    images: { 'images/cover.jpg': join(root, 'cover.jpg') },
    platforms: ['weixin'],
    cover: 'images/cover.jpg',
    coverCrops: { head: { x1: 0.6, y1: 0.5, x2: 0.2, y2: 0.1 }, card: { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.9 } },
    digest: '这是我认真写的摘要',
    tags: [' 话题 ', '话题', '第二个'],
  })
  const rawCover = JSON.parse(await readFile(withCover.file, 'utf8'))
  assert.equal(rawCover.cover, 'images/cover.jpg')
  assert.equal(rawCover.digest, '这是我认真写的摘要')
  assert.deepEqual(rawCover.tags, ['话题', '第二个'])
  assert.deepEqual(rawCover.coverCrops, { head: { x1: 0.2, y1: 0.1, x2: 0.6, y2: 0.5 }, card: { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.9 } })
  const halfCrops = await writePublishTask({
    itemId: 'it_c1',
    title: '缺一块框的稿',
    articleMd: '# 正文',
    images: { 'images/cover.jpg': join(root, 'cover.jpg') },
    platforms: ['weixin'],
    cover: 'images/cover.jpg',
    coverCrops: { head: { x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.8 } },
  })
  assert.equal(JSON.parse(await readFile(halfCrops.file, 'utf8')).coverCrops, undefined, '缺一块框就整块省略(退回默认取景)')
  const noCover = await writePublishTask({
    itemId: 'it_c2',
    title: '无封面的稿',
    articleMd: '# 正文',
    images: {},
    platforms: ['weixin'],
    coverCrops: { head: { x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.8 }, card: { x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.8 } },
  })
  const rawNoCover = JSON.parse(await readFile(noCover.file, 'utf8'))
  assert.equal(rawNoCover.coverCrops, undefined, '没有封面时取景省略(没有裁剪对象)')
})

test('发布任务正文在旧截断点和单片边界都能完整送达', async () => {
  const { handlers } = createCore()
  const single = CHUNK_B64 / 4 * 3 // 一片能容纳的 UTF-8 字节数
  const htmlStart = '<p style="color:#333">'
  const htmlEnd = 'END</p>'
  for (const [mdSize, htmlSize] of [[200_000, 1_000_000], [200_001, 1_044_010], [single, single], [single + 1, single + 1]]) {
    const articleMd = '# Title\n'.padEnd(mdSize - 3, 'a') + 'END'
    const articleHtml = htmlStart.padEnd(htmlSize - htmlEnd.length, 'b') + htmlEnd
    const { operationId } = await writePublishTask({ itemId: 'work-large', articleMd, articleHtml, platforms: ['weixin'] })
    const { task } = await handlers.claim({ operationId })
    for (const [name, meta, source] of [['article', task.article, articleMd], ['article-html', task.articleHtml, articleHtml]]) {
      const parts = []
      for (let shard = 0; shard < meta.shards; shard++) {
        const reply = await handlers.content({ operationId, name, shard })
        assert.equal(reply.ok, true)
        assert.ok(Buffer.byteLength(JSON.stringify(reply)) < 1024 * 1024, '单条 NM 消息应小于 1 MiB')
        parts.push(reply.data)
      }
      const received = Buffer.from(parts.join(''), 'base64').toString('utf8')
      assert.equal(received.length, source.length, `${name}: ${source.length} 码元应完整送达`)
      assert.ok(received === source, `${name}: 内容必须逐字一致`)
      assert.equal(meta.shards, Math.ceil(Buffer.byteLength(source) / single))
    }
  }
})

test('发布回执落成作品 dispatches,投递成功即发布', async () => {
  await store.mutate('建作品', (draft) => {
    const { receipts } = applyOps(draft, [{ op: 'add_item', title: '投递目标', body: '素材正文' }])
    const workId = applyOps(draft, [{ op: 'create_work', itemIds: [receipts[0].target] }]).receipts[0].target
    applyOps(draft, [{ op: 'update_work', id: workId, rev: 0, title: '投递目标', article: '正文' }])
    draft.items.find(row => row.id === receipts[0].target).scheduledAt = new Date().toISOString()
    return draft
  })
  const paths = bridgePaths()
  await mkdir(paths.receipts, { recursive: true })
  const state0 = await store.read()
  const work0 = state0.works.find(row => row.current.title === '投递目标')
  await writeFile(join(paths.receipts, 'dispatch-r1.json'), JSON.stringify({
    operationId: 'r1',
    itemId: work0.id,
    snapshot: { rev: work0.current.rev, title: '回执快照', article: '回执正文', themeId: 'paper' },
    results: [
      { platform: 'zhihu', ok: true, url: 'https://zhuanlan.zhihu.com/p/1/edit', warning: ` ${'图'.repeat(201)} ` },
      { platform: 'juejin', ok: false, error: '未登录', warning: '不是成功提示' },
    ],
  }))
  await digestReceipts(store)
  const state = await store.read()
  const work = state.works.find(row => row.id === work0.id)
  assert.equal(work.publication.dispatches.length, 2)
  assert.deepEqual(work.publication.dispatches.map(entry => entry.operationId), ['r1', 'r1'])
  assert.equal(work.publication.dispatches[0].platform, 'zhihu')
  assert.equal(work.publication.dispatches[0].ok, true)
  assert.equal(work.publication.dispatches[0].label, undefined, 'DSL 显示名由静态表提供,不写进历史')
  assert.equal(work.publication.dispatches[1].ok, false)
  assert.equal(work.publication.dispatches[1].error, '未登录')
  assert.equal(work.publication.dispatches[0].warning, '图'.repeat(200))
  assert.equal(work.publication.dispatches[1].warning, undefined)
  assert.equal(work.publication.status, 'published')
  assert.ok(work.publication.publishedAt)
  assert.equal(work.published, undefined)
  assert.equal(work.publication.targets.zhihu.snapshot.title, '回执快照', '旧快照保留实际投递内容，不读取当前稿')
  assert.equal(work.publication.targets.zhihu.snapshot.article, '回执正文')
  assert.equal(work.publication.targets.zhihu.draftId, 'general')
  const item = state.items.find(row => row.title === '投递目标')
  assert.equal(item.dispatches, undefined, '回执不再挂到素材上')
  assert.ok(!(await readdir(paths.receipts)).includes('dispatch-r1.json'))
})

test('升级前的发布回执重放仍幂等，没有编号的历史不会冒充本次结果', async () => {
  const id = 'pre-upgrade-receipt', results = [{ platform: 'zhihu', ok: false, error: '旧回执' }]
  const { receipts } = bridgePaths()
  await mkdir(receipts, { recursive: true })
  const workId = (await store.mutate('旧存档', draft => {
    const created = applyOps(draft, [{ op: 'create_work', title: '旧存档' }]).receipts[0].target
    const original = { ...results[0], at: '2026-01-01T00:00:00Z' }
    draft.works.find(row => row.id === created).publication.dispatches = [original]
    draft.bridgeSeen = { ...draft.bridgeSeen, [id]: { digest: JSON.stringify([created, results]), result: { ok: true }, at: original.at } }
    return { state: draft, workId: created }
  })).workId
  await writeFile(join(receipts, `dispatch-${id}.json`), JSON.stringify({ operationId: id, itemId: workId, results }))
  await digestReceipts(store)
  const history = (await store.read()).works.find(row => row.id === workId).publication.dispatches
  assert.equal(history.length, 1)
  assert.equal(history[0].operationId, undefined)
  assert.ok(!(await readdir(receipts)).some(name => name.includes(id)), '旧摘要可直接认领消化，不留下 .failed')
})

test('投递目标快照让自建站可投递,回执记下站点显示名', async () => {
  const paths = bridgePaths()
  await mkdir(paths.root, { recursive: true })
  await writeFile(paths.targets, JSON.stringify({
    at: '2026-11-24T00:00:00.000Z',
    platforms: [{ id: 'zhihu', name: '知乎', authenticated: true }],
    cms: [{
      id: 'cms_wordpress_12345678', type: 'wordpress', name: '我的博客',
      url: 'https://blog.example.com', username: 'me', connected: true,
    }],
    hidden: [],
  }))

  const task = await writePublishTask({
    itemId: 'it_cms',
    title: '自建站稿',
    articleMd: '# 正文',
    images: {},
    platforms: ['zhihu', 'cms_wordpress_12345678', 'cms_unknown_00000000', 'unknown-platform'],
  })
  const raw = JSON.parse(await readFile(task.file, 'utf8'))
  assert.deepEqual(raw.platforms, ['zhihu', 'cms_wordpress_12345678'])

  const state0 = await store.read()
  const work0 = state0.works.find(row => row.current.title === '投递目标')
  await writeFile(join(paths.receipts, 'dispatch-r-cms.json'), JSON.stringify({
    operationId: 'r-cms',
    itemId: work0.id,
    results: [{
      platform: 'cms_wordpress_12345678',
      platformName: '改名后的博客',
      warning: '   ',
      ok: true,
      url: 'https://blog.example.com/wp-admin/post.php?post=1',
    }],
  }))
  await digestReceipts(store)
  const state = await store.read()
  const work = state.works.find(row => row.id === work0.id)
  const row = work.publication.dispatches.find(dispatch => dispatch.platform === 'cms_wordpress_12345678')
  assert.equal(row.ok, true)
  assert.equal(row.label, '改名后的博客')
  assert.equal(row.warning, undefined, '空白提示不写入投递历史')
})

test('整批目标均可落账，超出一个即不入队，新摘要会检查第十一项', async () => {
  const paths = bridgePaths(), adapters = Object.keys(BRIDGE_ADAPTERS)
  const sites = Array.from({ length: MAX_DISPATCH_TARGETS - adapters.length }, (_, i) => `cms_qa_limit_${i}`)
  const platforms = [...adapters, ...sites]
  const extra = 'cms_qa_limit_extra'
  await mkdir(paths.root, { recursive: true })
  await writeFile(paths.targets, JSON.stringify({
    cms: [...sites, extra].map(id => ({ id, name: '合成站', type: 'wordpress', connected: true })),
  }))
  const itemId = (await store.mutate('合成作品', draft => ({ state: draft, workId: applyOps(draft, [{ op: 'create_work', title: '平台上限' }]).receipts[0].target }))).workId
  const task = await writePublishTask({ itemId, platforms: [...platforms, platforms[0], 'untrusted'] })
  assert.deepEqual(task.platforms, platforms)
  const queued = await readdir(paths.outbox)
  await assert.rejects(writePublishTask({ itemId, platforms: [...platforms, extra] }), /每批最多投递/)
  assert.deepEqual(await readdir(paths.outbox), queued)
  const id = task.operationId, file = join(paths.receipts, `dispatch-${id}.json`)
  const results = task.platforms.map((platform, i) => ({ platform, ok: i % 2 === 0 }))
  const write = rows => writeFile(file, JSON.stringify({ operationId: id, itemId, results: rows }))
  await write([{ platform: 'untrusted', ok: true }, { platform: platforms[0], ok: 'true' }, ...results])
  await digestReceipts(store)
  const history = async () => (await store.read()).works.find(w => w.id === itemId).publication.dispatches
  assert.deepEqual((await history()).map(({ platform, ok, operationId }) => ({ platform, ok, operationId })), results.map(row => ({ ...row, operationId: id })))
  assert.equal((await history())[10].platform, results[10].platform)
  await write(results.map((row, i) => i === 10 ? { ...row, ok: !row.ok } : row))
  await digestReceipts(store)
  assert.ok((await readdir(paths.receipts)).includes(`dispatch-${id}.json.failed`), '改动第十一项也应当拒绝')
  assert.equal((await history()).length, MAX_DISPATCH_TARGETS)
})

test('旧版有十行摘要的长回执可重放，但不能据此补录尾部', async () => {
  const results = Object.keys(BRIDGE_ADAPTERS).slice(0, 12).map((platform, i) => ({ platform, ok: i === 0 }))
  const id = 'old-ten', itemId = (await store.mutate('旧存档', draft => {
    const workId = applyOps(draft, [{ op: 'create_work', title: '旧的长回执' }]).receipts[0].target
    draft.works.find(w => w.id === workId).publication.dispatches = results.slice(0, 10)
    draft.bridgeSeen = { ...draft.bridgeSeen, [id]: { digest: JSON.stringify([workId, results.slice(0, 10)]), result: { ok: true } } }
    return { state: draft, workId }
  })).workId
  const { receipts } = bridgePaths()
  await mkdir(receipts, { recursive: true })
  const replay = results.map((row, i) => i === 0 ? { ...row, warning: '旧宿主不把此字段记入摘要' } : row)
  await writeFile(join(receipts, `dispatch-${id}.json`), JSON.stringify({ operationId: id, itemId, results: replay }))
  await digestReceipts(store)
  assert.deepEqual((await store.read()).works.find(w => w.id === itemId).publication.dispatches, results.slice(0, 10))
  assert.ok(!(await readdir(receipts)).some(file => file.includes(id)))
})

test('回执里的非 http(s) 草稿链接被剥掉', async () => {
  const state0 = await store.read()
  const work0 = state0.works.find(row => row.current.title === '投递目标')
  const paths = bridgePaths()
  await mkdir(paths.receipts, { recursive: true })
  await writeFile(join(paths.receipts, 'dispatch-r2.json'), JSON.stringify({
    operationId: 'r2',
    itemId: work0.id,
    results: [{ platform: 'weixin', ok: true, url: 'javascript:alert(1)' }],
  }))
  await digestReceipts(store)
  const state = await store.read()
  const work = state.works.find(row => row.id === work0.id)
  const last = work.publication.dispatches.at(-1)
  assert.equal(last.platform, 'weixin')
  assert.ok(!last.url, '危险链接必须剥掉')
})

test('bridgeStatus 读 NM 配对结果并统计队列', async () => {
  const paths = bridgePaths()
  await mkdir(paths.root, { recursive: true })
  let status = await bridgeStatus()
  assert.equal(status.paired, false)
  assert.ok(status.pending.inbox >= 0)
  await writeFile(join(paths.root, 'native.json'), JSON.stringify({
    v: 1, hostName: 'app.dswritesync.plugin', extensionId: 'hhkhkekbflmcnpbiiihpmgecpaicblbd',
    manifestPath: 'C:/plugin/native/app.dswritesync.plugin.json', supported: true,
    vendors: { 'Google\\Chrome': true, 'Microsoft\\Edge': false }, registeredAt: new Date().toISOString(),
  }))
  status = await bridgeStatus()
  assert.equal(status.paired, true)
  assert.equal(status.extensionId, 'hhkhkekbflmcnpbiiihpmgecpaicblbd')
  assert.deepEqual(status.browsers, ['Google\\Chrome'])
  assert.ok(status.pending.outbox >= 0)
})

test('bridgeStatus 只看当前会话的扩展回应，忽略旧presence和配对', async () => {
  const paths = bridgePaths()
  const stamp = Date.now()
  await mkdir(paths.root, { recursive: true })
  await writeFile(join(paths.root, 'native.json'), JSON.stringify({
    v: 1, hostName: 'app.dswritesync.plugin', extensionId: 'hhkhkekbflmcnpbiiihpmgecpaicblbd',
    manifestPath: 'C:/plugin/native/app.dswritesync.plugin.json', supported: true,
    vendors: { 'Google\\Chrome': true }, registeredAt: new Date(stamp).toISOString(),
  }))
  await writeFile(paths.presence, JSON.stringify({ at: new Date(stamp).toISOString(), pid: 1 }))
  let status = await bridgeStatus({ now: () => stamp })
  assert.equal(status.paired, true)
  assert.equal(status.connected, false, '旧助手活动文件与配对都不能伪装实时连接')
  assert.equal(status.lastSeenAt, null)
  await mkdir(paths.connections, { recursive: true })
  const session = join(paths.connections, 'live-session.json')
  await writeFile(session, JSON.stringify({ at: new Date(stamp).toISOString() }))
  status = await bridgeStatus({ now: () => stamp + 8999 })
  assert.equal(status.connected, true)
  assert.equal(status.lastSeenAt, new Date(stamp).toISOString())
  assert.equal((await bridgeStatus({ now: () => stamp + 9000 })).connected, false)
  assert.equal((await bridgeStatus({ now: () => stamp - 1 })).connected, false, '时钟回拨不能把未来时间当成在线')
  await writeFile(join(paths.connections, 'second-session.json'), JSON.stringify({ at: new Date(stamp + 9000).toISOString() }))
  assert.equal((await bridgeStatus({ now: () => stamp + 9000 })).connected, true, '只要另一条仍活着就整体在线')
})

test('normalizeCaptureUrl 去掉 utm/fbclid/gclid 噪声、fragment 与尾斜杠', () => {
  assert.equal(normalizeCaptureUrl('https://Example.com/a/?utm_source=rss&utm_medium=x&id=7#top'), 'https://example.com/a?id=7')
  assert.equal(normalizeCaptureUrl('https://example.com/a/?fbclid=1&gclid=2&utm_content=3'), 'https://example.com/a')
  assert.equal(normalizeCaptureUrl('https://example.com/a/?b=2&a=1'), 'https://example.com/a?a=1&b=2')
  assert.equal(normalizeCaptureUrl('https://example.com/'), 'https://example.com/')
  assert.equal(normalizeCaptureUrl('not a url'), null)
})

test('离线重复收进同一 URL(含 utm 噪声)只得到一张卡片,回执标 duplicate', async () => {
  const first = {
    operationId: 'test-dedup-1',
    url: 'https://example.com/post/dedup?utm_source=rss',
    title: '第一次收进',
    body: '正文',
  }
  await dropInbox(first)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const second = {
    operationId: 'test-dedup-2',
    url: 'https://example.com/post/dedup/?utm_medium=social&utm_campaign=x',
    title: '离线又收了一次',
    body: '正文',
  }
  await dropInbox(second)
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1, '重复件也走消化流程写回执')
  const state = await store.read()
  const hits = state.items.filter(row => typeof row.url === 'string' && row.url.startsWith('https://example.com/post/dedup'))
  assert.equal(hits.length, 1, '灵感墙不能出现两张同源卡片')
  assert.equal(hits[0].title, '第一次收进', '先到的卡片留下')
  assert.equal(hits[0].via, 'capture')
  const receipt = JSON.parse(await readFile(join(bridgePaths().receipts, 'import-test-dedup-2.json'), 'utf8'))
  assert.equal(receipt.ok, true)
  assert.equal(receipt.duplicate, true)
  assert.equal(receipt.itemId, hits[0].id)
})

test('去重只作用于收进来源的卡片,手动建的卡不挡新收进', async () => {
  await store.mutate('手动建卡', (draft) => {
    applyOps(draft, [{ op: 'add_item', kind: 'web', title: '手动粘贴', body: '', url: 'https://example.com/manual' }])
    return draft
  })
  await dropInbox({ operationId: 'test-dedup-manual', url: 'https://example.com/manual', title: '从浏览器收下', body: '' })
  assert.equal((await digestInbox(store, store.filesDir)).imported, 1)
  const state = await store.read()
  const hits = state.items.filter(row => row.url === 'https://example.com/manual')
  assert.equal(hits.length, 2, '手动卡与收进卡互不干扰')
  const captured = hits.find(row => row.via === 'capture')
  assert.ok(captured, '新收进的那张带 via=capture')
  const receipt = JSON.parse(await readFile(join(bridgePaths().receipts, 'import-test-dedup-manual.json'), 'utf8'))
  assert.ok(!receipt.duplicate, '手动卡不算重复')
})

test('适配器清单覆盖 21 个内容平台(排除 zip-download)', () => {
  assert.deepEqual(Object.keys(BRIDGE_ADAPTERS).sort(), [
    '51cto', 'aliyun', 'baijiahao', 'bilibili', 'cnblogs', 'csdn', 'douban',
    'eastmoney', 'imooc', 'juejin', 'oschina', 'segmentfault', 'sohu', 'sspai',
    'weibo', 'weixin', 'woshipm', 'xiaohongshu', 'xueqiu', 'yuque', 'zhihu',
  ])
  assert.equal(BRIDGE_ADAPTERS['51cto'], '51CTO')
  assert.equal(BRIDGE_ADAPTERS.woshipm, '人人都是产品经理')
  assert.equal(BRIDGE_ADAPTERS.aliyun, '阿里云开发者社区')
  assert.equal(BRIDGE_ADAPTERS.sspai, '少数派')
  assert.equal(BRIDGE_ADAPTERS.xiaohongshu, '小红书')
})

test('心跳文件:touchHeartbeat 建立并刷新 mtime,供 helper 判活', async () => {
  const paths = await touchHeartbeat()
  const stale = new Date('2000-01-01T00:00:00Z')
  await utimes(paths.heartbeat, stale, stale)
  const before = await stat(paths.heartbeat)
  assert.equal(before.size, 0, '首次建立的心跳也是空文件')
  await touchHeartbeat()
  const after = await stat(paths.heartbeat)
  assert.ok(after.mtimeMs > before.mtimeMs, '宿主必须刷新已有心跳')
  assert.equal(after.size, 0, '心跳是空文件,只承担活性')
})
