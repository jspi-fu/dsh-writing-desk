import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { contentValue, makeWork } from '../src/work.js'

const NOW = '2026-12-25T12:00:00.000Z'

function stateWithWork() {
  const work = makeWork({ id: 'w_1', current: { title: '标题', article: '正文' }, createdAt: NOW })
  return { state: { items: [], capsules: [], works: [work], styles: [], activeStyleId: null }, work }
}

function run(state, op) {
  return applyOps(state, [op])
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