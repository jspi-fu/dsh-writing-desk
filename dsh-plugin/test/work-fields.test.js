import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { CONTENT_FIELDS, CURRENT_FIELDS, currentSnapshot, hasUnpublishedChange, makeWork } from '../src/work.js'

const NOW = '2026-12-24T10:00:00.000Z'

function fixture() {
  const work = makeWork({ id: 'w_1', current: { title: '标题', article: '正文' }, createdAt: NOW })
  return { state: { items: [], capsules: [], works: [work], styles: [], activeStyleId: null }, work }
}

test('tags 与 digest 是内容字段并进入当前稿快照', () => {
  assert.ok(CONTENT_FIELDS.includes('tags'))
  assert.ok(CONTENT_FIELDS.includes('digest'))
  assert.ok(CURRENT_FIELDS.includes('tags'))
  assert.ok(CURRENT_FIELDS.includes('digest'))
  const { state, work } = fixture()
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 0, tags: ['AI', 'AI', ' 科技 '], digest: '一句话摘要' }])
  assert.deepEqual(work.current.tags, ['AI', '科技'])
  assert.equal(work.current.digest, '一句话摘要')
  const snapshot = currentSnapshot({ ...work.current, draftId: 'general' })
  assert.deepEqual(snapshot.tags, ['AI', '科技'])
  assert.equal(snapshot.digest, '一句话摘要')
})

test('tags 与 digest 变化推进 contentRev，写回相同值不重复推进', () => {
  const { state, work } = fixture()
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 0, article: '第二版' }])
  assert.equal(work.current.contentRev, 1)
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 1, tags: ['AI'] }])
  assert.equal(work.current.contentRev, 2)
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 2, digest: '摘要' }])
  assert.equal(work.current.contentRev, 3)
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 3, tags: ['AI'], digest: '摘要' }])
  assert.equal(work.current.contentRev, 3)
  assert.equal(work.current.rev, 4)
})

test('旧数据缺省 tags/digest 时只改标题或正文不会额外涨 contentRev', () => {
  const legacy = makeWork({ id: 'w_legacy', current: { title: '旧标题', article: '旧正文' }, createdAt: NOW })
  const state = { items: [], capsules: [], works: [legacy], styles: [], activeStyleId: null }
  assert.equal(legacy.current.contentRev, 0)
  applyOps(state, [{ op: 'update_work', id: legacy.id, rev: 0, title: '新标题' }])
  assert.equal(legacy.current.contentRev, 1)
  applyOps(state, [{ op: 'update_work', id: legacy.id, rev: 1, article: '新正文' }])
  assert.equal(legacy.current.contentRev, 2)
  applyOps(state, [{ op: 'update_work', id: legacy.id, rev: 2, tags: [], digest: '' }])
  assert.equal(legacy.current.contentRev, 2, '旧数据补空标签与空摘要不涨 contentRev')
})

test('tags 与 digest 进入发布改动比对；旧已发布副本缺省视为空值', () => {
  const { state, work } = fixture()
  const snapshot = currentSnapshot({ ...work.current, draftId: 'general', dispatchSequence: 1 })
  applyOps(state, [{ op: 'record_work_dispatch', id: work.id, snapshot, dispatch: { platform: 'zhihu', ok: true } }])
  assert.equal(hasUnpublishedChange(work, 'zhihu'), false)
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 0, tags: ['AI'] }])
  assert.equal(hasUnpublishedChange(work, 'zhihu'), true)

  const legacyWork = makeWork({ id: 'w_legacy', current: { title: '旧标题', article: '旧正文' }, createdAt: NOW })
  const legacySnapshot = { rev: 0, title: '旧标题', article: '旧正文', draftId: 'general', dispatchSequence: 1 }
  legacyWork.publication = { targets: { zhihu: { draftId: 'general', dispatchSequence: 1, snapshot: legacySnapshot } } }
  assert.equal(hasUnpublishedChange(legacyWork, 'zhihu'), false)
})

test('创建平台稿保留来源指针但不复制 tags 与 digest', () => {
  const { state, work } = fixture()
  applyOps(state, [{ op: 'update_work', id: work.id, rev: 0, tags: ['AI'], digest: '摘要' }])
  applyOps(state, [{ op: 'create_work_variant', id: work.id, draftId: 'zhihu', sourceRev: 1 }])
  assert.equal(work.variants.zhihu.current.tags, undefined)
  assert.equal(work.variants.zhihu.current.digest, undefined)
  assert.deepEqual(work.variants.zhihu.source, { draftId: 'general', contentRev: 1 })
})
