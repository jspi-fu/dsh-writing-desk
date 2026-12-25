import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { readTool } from '../src/tools/read.js'
import { writeTool } from '../src/tools/write.js'
import { Store } from '../src/store.js'
import { bridgePaths } from '../src/bridge.js'
import { PLATFORM_LIMITS } from '../src/platforms.js'

async function withDesk(run) {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-read-limits-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const store = new Store(join(home, 'writing-desk'))
    await store.read()
    const desk = { store }
    await run({ store, read: readTool(desk), write: writeTool(desk), home })
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  }
}

async function makeWorkWithStyle(store) {
  const created = await store.mutate('准备作品', draft => {
    applyOps(draft, [{ op: 'add_style', name: '小红书腔', summary: '短句、具体、不端着', platforms: ['xiaohongshu'], reassign: true }])
    return applyOps(draft, [{ op: 'create_work' }])
  })
  return created.receipts.at(-1).target
}

test('writing_desk_read 按 draftId 返回 limits、完整 voice、真实来源与中文 label', async () => {
  await withDesk(async ({ store, read, write }) => {
    const workId = await makeWorkWithStyle(store)
    const general = await write.execute({ workId, rev: 0, title: '通用标题', article: '通用正文' })
    await write.execute({
      workId,
      draftId: 'xiaohongshu',
      create: true,
      sourceRev: general.rev,
      title: '小红书标题',
      article: '小红书正文',
      tags: ['AI', '科技'],
      digest: '摘要',
    })
    const row = (await read.execute({ workIds: [workId], draftId: 'xiaohongshu' })).works[0]
    assert.equal(row.label, '小红书')
    assert.equal(row.exists, true)
    assert.deepEqual(row.limits, PLATFORM_LIMITS.xiaohongshu)
    assert.match(row.style.voice, /短句、具体、不端着/)
    assert.equal(row.source.sourceDraftId, 'general')
    assert.equal(row.source.label, '通用稿')
    assert.deepEqual(row.tags, ['AI', '科技'])
    assert.equal(row.digest, '摘要')
  })
})

test('目标稿不存在时仍返回该平台文风与限制', async () => {
  await withDesk(async ({ store, read }) => {
    const workId = await makeWorkWithStyle(store)
    const row = (await read.execute({ workIds: [workId], draftId: 'xiaohongshu' })).works[0]
    assert.equal(row.exists, false)
    assert.equal(row.label, '小红书')
    assert.deepEqual(row.limits, PLATFORM_LIMITS.xiaohongshu)
    assert.ok(row.style.voice)
  })
})

test('当前目标快照的自建站名称与 limits 用于读取，目标不存在也可见', async () => {
  await withDesk(async ({ store, read, home }) => {
    const workId = await makeWorkWithStyle(store)
    await mkdir(bridgePaths().root, { recursive: true })
    await writeFile(bridgePaths().targets, JSON.stringify({
      at: '2026-12-24T00:00:00.000Z',
      platforms: [],
      cms: [{
        id: 'cms_blog',
        type: 'wordpress',
        name: '我的博客',
        url: 'https://blog.example.com',
        username: 'me',
        connected: true,
        limits: { titleMax: 88, bodyMax: 5000 },
      }],
      hidden: [],
    }))
    const row = (await read.execute({ workIds: [workId], draftId: 'cms_blog' })).works[0]
    assert.equal(row.exists, false)
    assert.equal(row.label, '我的博客')
    assert.deepEqual(row.limits, { titleMax: 88, bodyMax: 5000 })
  })
})

test('write 拒绝自造目标别名，允许当前快照中的站点 ID', async () => {
  await withDesk(async ({ store, read, write }) => {
    const workId = await makeWorkWithStyle(store)
    await assert.rejects(write.execute({ workId, draftId: 'my-made-up-site', create: true, sourceRev: 0, article: '正文' }), /目标/)
    await mkdir(bridgePaths().root, { recursive: true })
    await writeFile(bridgePaths().targets, JSON.stringify({
      at: '2026-12-24T00:00:00.000Z',
      platforms: [],
      cms: [{ id: 'cms_blog', type: 'wordpress', name: '我的博客', connected: true }],
      hidden: [],
    }))
    const created = await write.execute({ workId, draftId: 'cms_blog', create: true, sourceRev: 0, article: '站点正文' })
    assert.equal(created.draftId, 'cms_blog')
    const row = (await read.execute({ workIds: [workId], draftId: 'cms_blog' })).works[0]
    assert.equal(row.exists, true)
    assert.equal(row.label, '我的博客')
  })
})

test('平台稿读取与润色沿用写入时的文风快照，不被改绑影响', async () => {
  await withDesk(async ({ store, read, write }) => {
    const workId = await makeWorkWithStyle(store)
    const general = await write.execute({ workId, rev: 0, title: '通用标题', article: '通用正文' })
    await write.execute({ workId, draftId: 'xiaohongshu', create: true, sourceRev: general.rev, article: '旧文风正文' })
    await store.mutate('改绑文风', draft => {
      const old = draft.styles.find(row => row.platforms?.includes('xiaohongshu'))
      old.platforms = []
      applyOps(draft, [{ op: 'add_style', name: '新文风', summary: '新的声音', platforms: ['xiaohongshu'], reassign: true }])
      return draft
    })
    const before = (await read.execute({ workIds: [workId], draftId: 'xiaohongshu' })).works[0]
    assert.equal(before.style.name, '小红书腔')
    assert.match(before.style.voice, /短句、具体、不端着/)
    const written = await write.execute({ workId, draftId: 'xiaohongshu', rev: before.rev, article: '润色后的正文' })
    const after = (await read.execute({ workIds: [workId], draftId: 'xiaohongshu' })).works[0]
    assert.equal(after.style.name, '小红书腔')
    assert.match(after.style.voice, /短句、具体、不端着/)
    assert.equal(after.existingDraft.text, '润色后的正文')
    assert.equal(written.rev, after.rev)
  })
})
