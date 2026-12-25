import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { contentValue, makeWork } from '../src/work.js'

const NOW = '2026-12-25T12:00:00.000Z'

function stateWithWork() {
  const work = makeWork({ id: 'w_1', current: { title: '标题', article: '正文' }, createdAt: NOW })
  return { state: { items: [], capsules: [], works: [work], styles: [], activeStyleId: null }, work }
}

function run(state, op, options) {
  return applyOps(state, [op], options)
}

test('tags 与 digest 进入 contentRev，重复写入不涨版本', () => {
  const { state, work } = stateWithWork()
  assert.equal(work.current.contentRev, 0)
  run(state, { op: 'update_work', id: work.id, rev: 0, tags: [' 话题 ', '话题', '另一个'], digest: '摘要' })
  assert.deepEqual(work.current.tags, ['话题', '另一个'])
  assert.equal(work.current.digest, '摘要')
  assert.equal(work.current.contentRev, 1)
  run(state, { op: 'update_work', id: work.id, rev: 1, tags: ['话题', '另一个'], digest: '摘要' })
  assert.equal(work.current.contentRev, 1)
})

test('旧稿件缺省 tags/digest 不把空值当改动', () => {
  assert.deepEqual(contentValue('tags', undefined), [])
  assert.equal(contentValue('digest', undefined), '')
  const { state, work } = stateWithWork()
  run(state, { op: 'update_work', id: work.id, rev: 0, title: '新标题' })
  assert.equal(work.current.contentRev, 1)
  assert.deepEqual(work.current.tags, undefined)
})

test('新建平台稿只接受当前目标快照里的 ID', () => {
  const targets = { platforms: [{ id: 'weixin', name: '公众号', authenticated: true }], cms: [], hidden: [] }
  const { state, work } = stateWithWork()
  const rejected = run(state, { op: 'create_work_variant', id: work.id, draftId: 'custom-site', sourceRev: 0 }, { targets })
  assert.deepEqual(rejected.errors, ['未知的发布目标：custom-site'])
  assert.deepEqual(work.variants, {})
  const accepted = run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 }, { targets })
  assert.deepEqual(accepted.errors, [])
  assert.equal(work.variants.weixin.current.article, undefined)
  assert.equal(work.variants.weixin.source.draftId, 'general')
  const rejectedWrite = run(state, { op: 'write_work', id: work.id, draftId: 'custom-site', rev: 0, article: '不应写入' }, { targets })
  assert.deepEqual(rejectedWrite.errors, ['未知的发布目标：custom-site'])
})
