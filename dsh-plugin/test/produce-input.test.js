import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { resolveProduceInput } from '../src/produce-input.js'
import { buildSeed } from '../src/seed.js'

const NOW = new Date('2026-10-31T15:00:00+08:00')

function seed() {
  return buildSeed(NOW)
}

test('四种成稿输入归一为同一种 {sourceIds, targetId}', () => {
  const state = seed()
  applyOps(state, [
    { op: 'add_capsule', name: '甲', itemIds: ['seed_1', 'seed_2'] },
    { op: 'add_capsule', name: '乙', itemIds: ['seed_3', 'seed_4'] },
  ])
  const capA = state.capsules.find(row => row.name === '甲')
  const capB = state.capsules.find(row => row.name === '乙')
  assert.deepEqual(resolveProduceInput(state, { id: 'seed_2' }), { sourceIds: ['seed_2'], targetId: 'seed_2' })
  assert.deepEqual(resolveProduceInput(state, { itemIds: ['seed_2'] }), { sourceIds: ['seed_2'], targetId: 'seed_2' })
  assert.deepEqual(resolveProduceInput(state, { itemIds: ['seed_1', 'seed_2'] }), { sourceIds: ['seed_1', 'seed_2'], targetId: 'seed_1' })
  assert.deepEqual(resolveProduceInput(state, { capsuleIds: [capA.id] }), { sourceIds: ['seed_1', 'seed_2'], targetId: 'seed_1' })
  assert.deepEqual(resolveProduceInput(state, { capsuleIds: [capB.id, capA.id] }), { sourceIds: ['seed_3', 'seed_4', 'seed_1', 'seed_2'], targetId: 'seed_3' })
})

test('去重并保持给定顺序', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '堆', itemIds: ['seed_2', 'seed_3'] }])
  const [capsule] = state.capsules
  assert.deepEqual(resolveProduceInput(state, { itemIds: ['seed_1', 'seed_1', 'seed_2'] }).sourceIds, ['seed_1', 'seed_2'])
  assert.deepEqual(
    resolveProduceInput(state, { itemIds: ['seed_1', 'seed_2'], capsuleIds: [capsule.id] }).sourceIds,
    ['seed_1', 'seed_2', 'seed_3'],
  )
})

test('已删除的灵感被过滤;全部失效时报 400', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '堆', itemIds: ['seed_1', 'seed_2', 'seed_3'] }])
  const [capsule] = state.capsules
  applyOps(state, [{ op: 'delete_item', id: 'seed_1' }])
  assert.deepEqual(resolveProduceInput(state, { itemIds: ['seed_1', 'seed_2'] }).sourceIds, ['seed_2'])
  assert.deepEqual(resolveProduceInput(state, { capsuleIds: [capsule.id] }).sourceIds, ['seed_2', 'seed_3'])
  const err = (() => { try { resolveProduceInput(state, { itemIds: ['seed_1'] }); return null } catch (error) { return error } })()
  assert.ok(err)
  assert.equal(err.status, 400)
  assert.throws(() => resolveProduceInput(state, { itemIds: [] }), err => err.status === 400)
  assert.throws(() => resolveProduceInput(state, {}), err => err.status === 400)
})

test('create_work:胶囊整堆立一篇作品,快照带标题,当前稿从来源标题起步', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '堆', itemIds: ['seed_1', 'seed_2'] }])
  const [capsule] = state.capsules
  const { receipts, errors } = applyOps(state, [{ op: 'create_work', capsuleIds: [capsule.id] }])
  assert.deepEqual(errors, [])
  const work = state.works.find(row => row.id === receipts[0].target)
  assert.ok(work, '回执 target 就是作品 id')
  assert.deepEqual(work.sourceItemIds, ['seed_1', 'seed_2'])
  assert.deepEqual(work.sourceCapsuleIds, [capsule.id])
  assert.deepEqual(work.sourceSnapshot.map(row => row.itemId), ['seed_1', 'seed_2'])
  assert.equal(work.current.title, state.items.find(row => row.id === 'seed_1').title)
  assert.equal(work.current.article, '')
  assert.equal(work.current.rev, 0)
  assert.equal(work.publication.status, 'draft')
  assert.equal(work.published, undefined)
})

test('create_work:同源未开始的空作品复用,写过正文后仍独立新建;排期留给成功发布', () => {
  const state = seed()
  applyOps(state, [{ op: 'schedule_item', id: 'seed_2', scheduledAt: '2026-11-01T12:00:00.000Z' }])
  const firstResult = applyOps(state, [{ op: 'create_work', itemIds: ['seed_2'] }])
  const first = firstResult.receipts[0].target
  assert.doesNotMatch(firstResult.receipts[0].text, /已消费/)
  const second = applyOps(state, [{ op: 'create_work', itemIds: ['seed_2'] }]).receipts[0].target
  assert.equal(first, second, '完全未开始的同源空作品直接复用')
  assert.equal(state.works.filter(row => !row.demo).length, 1)
  assert.ok(state.items.find(row => row.id === 'seed_2').scheduledAt, '建稿不消费排期')

  const wrote = applyOps(state, [{ op: 'write_work', id: first, rev: 0, article: '已经写过正文' }])
  assert.doesNotMatch(wrote.receipts[0].text, /已消费/)
  assert.ok(state.items.find(row => row.id === 'seed_2').scheduledAt, '写正文不消费排期')
  applyOps(state, [{ op: 'record_work_dispatch', id: first, dispatch: { platform: 'weixin', ok: true } }])
  assert.ok(!state.items.find(row => row.id === 'seed_2').scheduledAt, '成功发布后才消费排期')
  const third = applyOps(state, [{ op: 'create_work', itemIds: ['seed_2'] }]).receipts[0].target
  assert.notEqual(first, third, '写过正文的作品不会被复用覆盖')
  assert.equal(state.works.filter(row => !row.demo).length, 2)
  applyOps(state, [{ op: 'delete_work', id: first }])
  assert.deepEqual(state.works.filter(row => !row.demo).map(row => row.id), [third])
  assert.ok(state.items.some(row => row.id === 'seed_2'))
})

test('write_work:会话写回落当前稿,rev 前进;旧 rev 被 409 拦下且正文不动', () => {
  const state = seed()
  const workId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  const { receipts } = applyOps(state, [{
    op: 'write_work', id: workId, rev: 0,
    title: '会话标题', article: '# 会话标题\n\n正文', coverText: '封面字',
    intent: { purpose: '教程', status: 'confirmed' },
    images: [{ src: 'writing-desk/files/a.png', caption: '示意图', anchor: '第一步' }],
  }])
  assert.match(receipts[0].text, /会话写回了/)
  const work = state.works.find(row => row.id === workId)
  assert.equal(work.current.title, '会话标题')
  assert.equal(work.current.article, '# 会话标题\n\n正文')
  assert.equal(work.current.coverText, '封面字')
  assert.equal(work.current.intent.status, 'confirmed')
  assert.equal(work.current.images[0].anchor, '第一步')
  assert.equal(work.current.rev, 1)
  assert.equal(work.current.snapshots, undefined)
  assert.equal(work.current.aiArticle, undefined)
  const stale = applyOps(state, [{ op: 'write_work', id: workId, rev: 0, article: '会话的新版正文' }])
  assert.equal(stale.errors.length, 1)
  assert.equal(stale.conflicts.length, 1)
  assert.equal(stale.conflicts[0].rev, 1)
  assert.equal(work.current.article, '# 会话标题\n\n正文')
  applyOps(state, [{ op: 'write_work', id: workId, rev: 0, article: '确认覆盖的正文', force: true }])
  assert.equal(work.current.article, '确认覆盖的正文')
  assert.equal(work.current.rev, 2)
})

test('update_work:自动保存走同一套字段与乐观锁,不带业务字段时不前进 rev', () => {
  const state = seed()
  const workId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  const work = state.works.find(row => row.id === workId)
  applyOps(state, [{ op: 'update_work', id: workId, rev: 0, article: '我手写的' }])
  assert.equal(work.current.article, '我手写的')
  assert.equal(work.current.rev, 1)
  applyOps(state, [{ op: 'update_work', id: workId, rev: 1 }])
  assert.equal(work.current.rev, 1)
  applyOps(state, [{ op: 'update_work', workId, rev: 1, coverText: '封面' }])
  assert.equal(work.current.coverText, '封面')
  assert.equal(work.current.rev, 2)
})

test('publish_work:只记旧确认事实，不伪造目标发布副本；空作品不许发布', () => {
  const state = seed()
  const empty = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  const blocked = applyOps(state, [{ op: 'publish_work', id: empty }])
  assert.match(blocked.errors[0], /还没有正文/)
  applyOps(state, [{ op: 'update_work', id: empty, rev: 0, article: '正文' }])
  const { receipts } = applyOps(state, [{ op: 'publish_work', id: empty }])
  assert.match(receipts[0].text, /已发布/)
  const work = state.works.find(row => row.id === empty)
  assert.equal(work.publication.status, 'published')
  assert.equal(work.published, undefined)
  assert.equal(work.publication.targets, undefined)
  applyOps(state, [{ op: 'update_work', id: empty, rev: 1, article: '改过的正文' }])
  assert.equal(work.published, undefined)
  assert.equal(work.current.article, '改过的正文')
})
