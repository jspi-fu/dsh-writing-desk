// 发布交接(工单 #9、ADR 0009/0013)的模块层测试:导出物(发布包文件夹)、投递任务与发布确认。
// 与 host.test.js 同一层:只直接调用领域模块,不启 HTTP、不渲染 UI、不真调 wechatsync。
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { exportPublishPackage } from '../src/publish.js'
import { applyOps } from '../src/ops.js'
import { buildSeed } from '../src/seed.js'
import { hasUnpublishedChange, isArchived, workDistilled, workState as publicationState } from '../src/work.js'
import hostPlugin from '../src/host.js'

const NOW = new Date('2026-10-31T15:00:00+08:00')
const STAMP = NOW.toISOString()

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

/** 从示例素材开一篇作品:返回 {state, work}。 */
function workState() {
  const state = buildSeed(NOW)
  const { receipts } = applyOps(state, [{ op: 'create_work', itemIds: ['seed_2'] }])
  const id = receipts[0].target
  applyOps(state, [{ op: 'update_work', id, rev: 0, title: '已排期的稿', article: '正文', cover: { prompt: 'c', status: 'done', src: 'writing-desk/files/a.jpg' } }])
  return { state, work: state.works.find(row => row.id === id) }
}

// 一份定稿:标题、正文(带小节)、封面、两张配图(一张挂在第一节)。
function published() {
  return {
    title: '第一篇成稿', article: '开头一段。\n\n## 第一节\n\n这里要改。\n\n## 第二节\n\n结尾。',
    cover: { prompt: 'c', status: 'done', src: 'writing-desk/files/a.jpg' },
    images: [
      { caption: '图注', prompt: 'i', status: 'done', anchor: '第一节', src: 'writing-desk/files/b.jpg' },
      { caption: '尾图', prompt: 'i2', status: 'done', src: 'writing-desk/files/c.png' },
    ],
  }
}

async function filesFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-pub-'))
  const filesDir = join(dir, 'files')
  await mkdir(filesDir)
  for (const name of ['a.jpg', 'b.jpg', 'c.png']) await writeFile(join(filesDir, name), PNG)
  return { dir, filesDir }
}

test('exportPublishPackage 写出 article.md + images/,图片引用都能解析到文件', async () => {
  const { dir, filesDir } = await filesFixture()
  try {
    const result = await exportPublishPackage(published(), { filesDir, exportDir: join(dir, 'out') })
    // 返回形状:{dir, articlePath, imageFiles}
    assert.equal(result.articlePath, join(result.dir, 'article.md'))
    assert.ok(Array.isArray(result.imageFiles))
    // 文件夹里只有 article.md 和 images/ 两种东西
    assert.deepEqual((await readdir(result.dir)).sort(), ['article.md', 'images'])
    // images/ 数量与成稿产物一致:封面 + 两张配图
    const images = (await readdir(join(result.dir, 'images'))).sort()
    assert.equal(images.length, 3)
    assert.deepEqual(result.imageFiles.map(f => f.split('/').pop()).sort(), images)
    // article.md 存在,标题在最前
    const article = await readFile(result.articlePath, 'utf8')
    assert.match(article, /^# 第一篇成稿\n/)
    // md 里的图片引用全部指向 images/ 内相对路径,且逐个可解析到真实文件
    const refs = [...article.matchAll(/!\[[^\]]*\]\((images\/[^)]+)\)/g)].map(m => m[1])
    assert.equal(refs.length, 3)
    for (const ref of refs) await stat(join(result.dir, ref))
    // 封面挂到了 --cover,配图按小节插回:第一节末尾是图注那张
    assert.match(article, /这里要改。\n\n!\[图注\]\(images\//)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('没有画出来的图不进文件夹,纯文字稿照样能导出', async () => {
  const { dir, filesDir } = await filesFixture()
  try {
    const production = published()
    production.cover = { prompt: 'c', status: 'failed' }
    production.images = [{ caption: '没画成', prompt: 'i', status: 'failed' }]
    const result = await exportPublishPackage(production, { filesDir, exportDir: join(dir, 'out') })
    assert.deepEqual(result.imageFiles, [])
    assert.deepEqual(await readdir(result.dir).then(names => names.sort()), ['article.md', 'images'])
    const article = await readFile(result.articlePath, 'utf8')
    assert.ok(!article.includes('](images/'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('确认发布:publish_work 冻结发布稿、写 published 与发布时间', () => {
  const { state, work } = workState()
  const { receipts, errors } = applyOps(state, [{ op: 'publish_work', id: work.id }])
  assert.equal(errors.length, 0)
  const after = state.works.find(row => row.id === work.id)
  assert.equal(after.publication.status, 'published')
  assert.ok(after.publication.publishedAt)
  assert.equal(after.published.title, '已排期的稿')
  assert.equal(after.published.article, '正文')
  assert.ok(receipts[0].text.includes('已发布'))
  // 之后改当前稿不动发布稿(ADR 0014)
  applyOps(state, [{ op: 'update_work', id: work.id, rev: after.current.rev, article: '改过的正文' }])
  assert.equal(after.published.article, '正文')
})

test('没确认就什么也不发生:空稿与找不到的作品都拒绝发布', () => {
  const { state, work } = workState()
  const empty = { ...work, id: 'w_empty', current: { title: '空', article: '', rev: 0 }, publication: { status: 'draft' } }
  state.works.push(empty)
  const { errors } = applyOps(state, [{ op: 'publish_work', id: 'w_empty' }, { op: 'publish_work', id: 'nope' }])
  assert.equal(errors.length, 2)
  assert.equal(empty.publication.status, 'draft')
  assert.equal(empty.published, undefined)
})

test('投递回执:成功即发布并冻结当时的当前稿,失败只记回执', () => {
  const { state, work } = workState()
  applyOps(state, [{ op: 'record_work_dispatch', id: work.id, dispatch: { platform: 'zhihu', ok: true, url: 'https://example.com/draft' } }], { autoArchive: false })
  assert.equal(work.publication.status, 'published')
  assert.equal(work.publication.autoArchived, false, '投递成功时固化自动归档决定')
  assert.equal(isArchived(work, { autoArchive: true }), false, '之后打开开关也不追溯移动')
  assert.ok(work.publication.publishedAt)
  // 投递即发布(ADR 0023):成功回执与 publish_work 做的是同一件事
  assert.equal(work.published.title, '已排期的稿')
  assert.equal(work.published.article, '正文')
  // 失败的平台只留回执,不改状态也不回退已成功的部分
  applyOps(state, [{ op: 'record_work_dispatch', id: work.id, dispatch: { platform: 'juejin', ok: false, error: '没登录' } }])
  assert.equal(work.publication.status, 'published')
  assert.equal(work.publication.dispatches.length, 2)
  assert.equal(work.publication.dispatches[1].error, '没登录')
  // 之后再改当前稿:冻结稿原地不动,只算「有改动·未重新发布」
  applyOps(state, [{ op: 'update_work', id: work.id, rev: work.current.rev, article: '改过的正文' }])
  assert.equal(work.published.article, '正文')
  assert.equal(hasUnpublishedChange(work), true)
})

test('投递回执按实际快照冻结,旧回执不覆盖新发布', () => {
  const { state, work } = workState()
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 0, article: '第一版' }])
  applyOps(state, [{ op: 'update_work', id: work.id, rev: work.current.rev, article: '第二版' }])
  applyOps(state, [{
    op: 'record_work_dispatch',
    id: work.id,
    snapshot: { rev: 1, title: '发出时', article: '第一版', themeId: 'paper' },
    dispatch: { platform: 'zhihu', ok: true },
  }])
  assert.equal(work.published.title, '发出时')
  assert.equal(work.published.article, '第一版')
  assert.equal(work.publication.publishedRev, 1)
  assert.equal(hasUnpublishedChange(work), true, '当前稿已继续改,发布稿仍是实际投递快照')

  applyOps(state, [{
    op: 'record_work_dispatch',
    id: work.id,
    snapshot: { rev: 0, title: '更旧', article: '第零版' },
    dispatch: { platform: 'juejin', ok: true },
  }])
  assert.equal(work.published.article, '第一版', '乱序到达的旧投递不能覆盖新发布稿')

  applyOps(state, [{
    op: 'record_work_dispatch',
    id: work.id,
    snapshot: { rev: work.current.rev, title: '第二版', article: '第二版' },
    dispatch: { platform: 'weixin', ok: true },
  }])
  assert.equal(work.published.article, '第二版')
})

test('archive_work:写 archivedAt,已经归档过就不动', () => {
  const { state, work } = workState()
  const rev = work.current.rev
  const { receipts, errors } = applyOps(state, [{ op: 'archive_work', id: work.id }])
  assert.deepEqual(errors, [])
  assert.equal(receipts[0].target, work.id)
  assert.ok(work.archivedAt)
  assert.equal(isArchived(work), true, '手写 archivedAt 的草稿也算归档')
  // 归档只写根字段:当前稿与 rev 都不动,所以也不需要乐观锁
  assert.equal(work.current.rev, rev)
  assert.equal(work.publication.status, 'draft')
  const first = work.archivedAt
  assert.deepEqual(applyOps(state, [{ op: 'archive_work', id: work.id }]).receipts, [])
  assert.equal(work.archivedAt, first, '重复归档是无操作')
  assert.match(applyOps(state, [{ op: 'archive_work', id: 'nope' }]).errors[0], /找不到这篇作品/)
})

test('mark_work_distilled:只写根上的提炼标记,重复登记是无操作', () => {
  const { state, work } = workState()
  const rev = work.current.rev
  assert.equal(workDistilled(work), false)
  const { receipts, errors } = applyOps(state, [{ op: 'mark_work_distilled', id: work.id }])
  assert.deepEqual(errors, [])
  assert.equal(receipts[0].target, work.id)
  assert.equal(workDistilled(work), true)
  // 与归档同一路:不动当前稿与 rev,所以也不要乐观锁
  assert.equal(work.current.rev, rev)
  assert.equal(work.publication.status, 'draft')
  const first = work.distilledAt
  assert.deepEqual(applyOps(state, [{ op: 'mark_work_distilled', id: work.id }]).receipts, [])
  assert.equal(work.distilledAt, first, '重复登记不刷新时间')
  assert.match(applyOps(state, [{ op: 'mark_work_distilled', id: 'nope' }]).errors[0], /找不到这篇作品/)
})

test('workState:历史值一律按已发布读,没有发布记录仍是草稿', () => {
  assert.equal(publicationState({ publication: { status: 'submitted' } }), 'published', 'submitted 不再是一个状态(ADR 0023)')
  assert.equal(publicationState({ publication: { status: 'draft' } }), 'draft')
  assert.equal(publicationState({}), 'draft')
  assert.equal(isArchived({ publication: { status: 'submitted' } }), true, '归成已发布后也就落在归档页')
})

test('自动归档在发布时固化,之后切开关不追溯移动作品', () => {
  const { state, work } = workState()
  assert.equal(isArchived(work), false, '草稿不在归档页')
  applyOps(state, [{ op: 'publish_work', id: work.id }])
  assert.equal(work.publication.autoArchived, true)
  assert.equal(isArchived(work, { autoArchive: false }), true, '发布时开了自动归档,之后关闭也仍留归档')
  applyOps(state, [{ op: 'update_work', id: work.id, rev: work.current.rev, article: '改过的正文' }])
  applyOps(state, [{ op: 'publish_work', id: work.id }], { autoArchive: false })
  assert.equal(work.publication.autoArchived, false, '重新发布时按当时开关固化')
  assert.equal(isArchived(work, { autoArchive: true }), false, '之后打开开关也不追溯移动')
})

test('旧已发布数据没有自动归档快照时,回退到当前开关', () => {
  assert.equal(isArchived({ publication: { status: 'published' } }, { autoArchive: false }), false)
  assert.equal(isArchived({ publication: { status: 'published' } }, { autoArchive: true }), true)
})

function hostCtx() {
  let handler = null
  const services = new Map([['connection', { requestRejection: () => undefined }]])
  const ctx = {
    get: name => services.get(name),
    provide: (name, value) => services.set(name, value),
    effect: (fn, name) => { if (name?.includes('routes')) fn() },
    webServer: { register: (options) => { handler = options.handler } },
  }
  hostPlugin.apply(ctx)
  const call = (path, method, body) => new Promise((resolve) => {
    const res = { statusCode: 0, headersSent: false, setHeader() {}, end: out => resolve({ status: res.statusCode, body: out ? JSON.parse(out) : null }) }
    const req = { url: `/writing-desk/${path}`, method, headers: { 'sec-fetch-site': 'same-origin' } }
    if (body !== undefined) req[Symbol.asyncIterator] = function* () { yield Buffer.from(JSON.stringify(body)) }
    handler(req, res)
  })
  return { post: (path, body) => call(path, 'POST', body), head: path => call(path, 'HEAD') }
}

/** 把一份带作品的状态写进临时 DSH_HOME,返回根目录。 */
async function seedHome() {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-pub-route-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const root = join(dir, 'writing-desk')
  await mkdir(join(root, 'files'), { recursive: true })
  await writeFile(join(root, 'files', 'a.jpg'), PNG)
  const { state, work } = workState()
  await writeFile(join(root, 'state.json'), JSON.stringify(state))
  return { dir, root, workId: work.id, restore: () => { if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous } }
}

test('work/export 路由:导出发布包、cliPath 落库,绝不顺手写已发布', async () => {
  const home = await seedHome()
  try {
    const { post } = hostCtx()
    assert.equal((await post('settings', { exportDir: join(home.dir, 'out') })).status, 200)
    const result = await post('work/export', { id: home.workId })
    assert.equal(result.status, 200)
    assert.equal(result.body.articlePath, join(result.body.dir, 'article.md'))
    assert.ok(await stat(join(result.body.dir, 'article.md')))
    assert.ok(await stat(join(result.body.dir, 'images', 'cover.jpg')))
    // 导出只是出文件:发布状态一动不动
    const after = result.body.state.works.find(row => row.id === home.workId)
    assert.equal(after.publication.status, 'draft')
    assert.equal(after.published, undefined)
    assert.equal(after.cliPath, result.body.dir)
    // 再导一次写回同一个文件夹,不另开新目录
    const again = await post('work/export', { id: home.workId })
    assert.equal(again.body.dir, result.body.dir)
    // 不存在的作品拒绝导出
    const empty = await post('work/export', { id: 'w_nope' })
    assert.equal(empty.status, 400)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('work/dispatch 路由:按选中平台写 outbox 任务(itemId 是作品 id),状态仍不动', async () => {
  const home = await seedHome()
  try {
    const { post } = hostCtx()
    assert.equal((await post('settings', { exportDir: join(home.dir, 'out') })).status, 200)
    // 封面引用与摘要走请求体顶层(ADR 0026):塞 snapshot 会被字段白名单剥掉
    const digest = '摘'.repeat(200)
    const result = await post('work/dispatch', {
      id: home.workId,
      platforms: ['zhihu', 'juejin', 'xiaohongshu', 'unknown-platform'],
      cover: 'writing-desk/files/a.jpg',
      digest,
      coverCrops: { head: { x1: 0.1, y1: 0.2, x2: 0.9, y2: 0.6 }, card: { x1: 0.05, y1: 0.1, x2: 0.95, y2: 1 } },
    })
    assert.equal(result.status, 200)
    assert.ok(result.body.operationId)
    const after = result.body.state.works.find(row => row.id === home.workId)
    assert.equal(after.publication.status, 'draft', '投递不得改发布状态')
    assert.equal(after.published, undefined)
    assert.equal(after.cliPath, result.body.dir)

    const outbox = join(home.dir, 'writing-desk', 'bridge', 'outbox')
    const files = (await readdir(outbox)).filter(name => /^publish-[\w-]+\.json$/.test(name))
    assert.equal(files.length, 1)
    const task = JSON.parse(await readFile(join(outbox, files[0]), 'utf8'))
    assert.equal(task.operationId, result.body.operationId)
    assert.equal(task.itemId, home.workId)
    assert.deepEqual(task.platforms, ['zhihu', 'juejin', 'xiaohongshu'])
    assert.deepEqual(result.body.platforms, task.platforms)
    assert.match(task.articleMd, /正文/)
    assert.ok(Object.keys(task.images).length >= 1, '发布包的图片映射要带进任务')
    // 封面引用翻成发布包引用(images/cover.<ext>)才对得上任务 images 的键;摘要截 120 字
    assert.match(task.cover, /^images\/cover\./)
    assert.ok(task.images[task.cover], '封面引用必须能在 images 映射里取到文件')
    assert.equal(task.digest, '摘'.repeat(120))
    assert.deepEqual(task.coverCrops, { head: { x1: 0.1, y1: 0.2, x2: 0.9, y2: 0.6 }, card: { x1: 0.05, y1: 0.1, x2: 0.95, y2: 1 } }, '封面两块取景框随封面透传,缺一块或非法才省略')
    assert.ok(!task.snapshot || (!('cover' in task.snapshot) && !('digest' in task.snapshot) && !('coverCrops' in task.snapshot)), 'cover/digest/coverCrops 不进 snapshot')

    // 没有可用平台 / 作品不存在都拒绝
    assert.equal((await post('work/dispatch', { id: home.workId, platforms: ['unknown-platform'] })).status, 400)
    assert.equal((await post('work/dispatch', { id: 'w_nope', platforms: ['zhihu'] })).status, 400)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('work/dispatch 路由:正文引用的图在素材库里没有就 400 硬拦,不出裂图任务', async () => {
  const home = await seedHome()
  try {
    const { post } = hostCtx()
    assert.equal((await post('settings', { exportDir: join(home.dir, 'out') })).status, 200)
    const applied = await post('ops', { ops: [{ op: 'update_work', id: home.workId, rev: 1, article: '带图正文\n\n![配图](images/gone.png)' }] })
    assert.equal(applied.status, 200)
    const result = await post('work/dispatch', { id: home.workId, platforms: ['zhihu'] })
    assert.equal(result.status, 400)
    assert.match(result.body.error, /gone\.png/)
    // 素材库补上文件后同一篇就能出任务
    await writeFile(join(home.root, 'files', 'gone.png'), PNG)
    const ok = await post('work/dispatch', { id: home.workId, platforms: ['zhihu'] })
    assert.equal(ok.status, 200)
    const outbox = join(home.dir, 'writing-desk', 'bridge', 'outbox')
    const files = (await readdir(outbox)).filter(name => /^publish-[\w-]+\.json$/.test(name))
    const task = JSON.parse(await readFile(join(outbox, files[0]), 'utf8'))
    assert.ok(task.images['images/gone.png'], '缺过的图补上后要真落进发布包')
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('本地 HEAD 只认可普通文件；绕过体检的裂图请求不出任务，补图后别名映射到真实文件', async () => {
  const home = await seedHome()
  try {
    const { head, post } = hostCtx()
    await post('settings', { exportDir: join(home.dir, 'out') })
    await mkdir(join(home.root, 'files', 'folder.png'))
    assert.equal((await head('files/a.jpg')).status, 200)
    assert.equal((await head('files/folder.png')).status, 404)
    assert.equal((await head('files/missing.png')).status, 404)
    const send = snapshot => post('work/dispatch', { id: home.workId, platforms: ['zhihu'], snapshot })
    for (const [article, missing] of [['![](images/folder.png)', 'folder.png'], ['![](images/nested/file.png)', 'nested/file.png']]) {
      const result = await send({ article })
      assert.equal(result.status, 400)
      assert.ok(result.body.error.includes(missing))
    }
    const snapshot = { article: '![](images/cover.jpg) ![](images/figure-2.png)', images: [{}, { src: 'writing-desk/files/b.png' }] }
    const missing = await send(snapshot)
    assert.equal(missing.status, 400)
    assert.match(missing.body.error, /images\/figure-2\.png/)
    const outbox = join(home.root, 'bridge', 'outbox')
    assert.deepEqual(await readdir(outbox).catch(err => err.code === 'ENOENT' ? [] : Promise.reject(err)), [])
    await writeFile(join(home.root, 'files', 'b.png'), 'restored')
    await writeFile(join(home.root, 'files', 'figure-2.png'), 'not the figure')
    const result = await send(snapshot)
    assert.equal(result.status, 200)
    assert.equal(await readFile(join(result.body.dir, 'images', 'figure-2.png'), 'utf8'), 'restored')
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('work/dispatch 路由:空标题快照归一化为来源标题,Markdown 与任务标题一致', async () => {
  const home = await seedHome()
  try {
    const { post } = hostCtx()
    assert.equal((await post('settings', { exportDir: join(home.dir, 'out') })).status, 200)
    const result = await post('work/dispatch', {
      id: home.workId,
      platforms: ['zhihu'],
      html: '<section id="wd"><p>快照正文</p></section>',
      snapshot: { rev: 0, title: '', article: '快照正文' },
    })
    assert.equal(result.status, 200)
    const outbox = join(home.dir, 'writing-desk', 'bridge', 'outbox')
    const files = (await readdir(outbox)).filter(name => /^publish-[\w-]+\.json$/.test(name))
    const task = JSON.parse(await readFile(join(outbox, files[0]), 'utf8'))
    assert.equal(task.title, '已排期的稿')
    assert.equal(task.snapshot.title, '已排期的稿')
    assert.match(task.articleMd, /^# 已排期的稿\n/)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})

test('work/dispatch 路由:标题、Markdown、HTML 与冻结快照来自同一份当前稿', async () => {
  const home = await seedHome()
  try {
    const { post } = hostCtx()
    assert.equal((await post('settings', { exportDir: join(home.dir, 'out') })).status, 200)
    const snapshot = { rev: 0, title: '快照标题', article: '快照正文', themeId: 'paper' }
    const result = await post('work/dispatch', {
      id: home.workId,
      platforms: ['zhihu'],
      html: '<section id="wd"><p>快照正文</p></section>',
      snapshot,
    })
    assert.equal(result.status, 200)
    const outbox = join(home.dir, 'writing-desk', 'bridge', 'outbox')
    const files = (await readdir(outbox)).filter(name => /^publish-[\w-]+\.json$/.test(name))
    assert.equal(files.length, 1)
    const task = JSON.parse(await readFile(join(outbox, files[0]), 'utf8'))
    assert.equal(task.title, '快照标题')
    assert.match(task.articleMd, /快照正文/)
    assert.doesNotMatch(task.articleMd, /已排期的稿/)
    assert.match(task.articleHtml, /快照正文/)
    assert.deepEqual(task.snapshot, snapshot)
  } finally {
    home.restore()
    await rm(home.dir, { recursive: true, force: true })
  }
})
