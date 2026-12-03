import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchPick, movePick, pickCommit, pickHint, PICK_LIMIT } from '../client/pick-create.js'

const rows = [
  { tag: '设计', count: 9 },
  { tag: '测试腔', count: 7 },
  { tag: 'AI', count: 5 },
  { tag: '慢写', count: 3 },
]
const nameOf = row => row.tag
const matched = (query, extra = {}) => matchPick(query, rows, { nameOf, ...extra })

test('matchPick：大小写不敏感的子串，中文按字命中，空串列全部', () => {
  assert.deepEqual(matched('ai').map(nameOf), ['AI'])
  assert.deepEqual(matched('AI').map(nameOf), ['AI'])
  assert.deepEqual(matched('测试').map(nameOf), ['测试腔'])
  assert.deepEqual(matched('设 计').map(nameOf), [])
  assert.deepEqual(matched('').map(nameOf), ['设计', '测试腔', 'AI', '慢写'])
  assert.deepEqual(matched('写').map(nameOf), ['慢写'])
})

test('matchPick：已选的不回进候选，最多 6 条', () => {
  assert.deepEqual(matched('', { exclude: ['设计'] }).map(nameOf), ['测试腔', 'AI', '慢写'])
  const many = Array.from({ length: 10 }, (_, i) => ({ tag: `标签${i}` }))
  assert.equal(matchPick('', many, { nameOf }).length, PICK_LIMIT)
  assert.equal(matchPick('', many, { nameOf, limit: 2 }).length, 2)
})

test('movePick：上下键到头回绕，空列表不高亮', () => {
  assert.equal(movePick(-1, 4, 1), 0)
  assert.equal(movePick(-1, 4, -1), 3)
  assert.equal(movePick(0, 4, -1), 3)
  assert.equal(movePick(3, 4, 1), 0)
  assert.equal(movePick(1, 4, 1), 2)
  assert.equal(movePick(-1, 0, 1), -1)
  assert.equal(movePick(0, 0, -1), -1)
})

test('pickCommit：高亮项 > 完全同名复用 > 部分命中仍新建 > 空串无事', () => {
  const partial = matched('测试')
  assert.equal(pickCommit('测试', partial, 0, nameOf).kind, 'pick')
  assert.equal(pickCommit('测试', partial, 0, nameOf).name, '测试腔')

  // 没按上下键：部分命中不自动套用候选名，直接建输入的名字
  const create = pickCommit('测试', partial, -1, nameOf)
  assert.deepEqual(create, { kind: 'create', name: '测试' })

  const exact = pickCommit('ai', matched('ai'), -1, nameOf)
  assert.equal(exact.kind, 'reuse')
  assert.equal(exact.name, 'AI')
  assert.equal(exact.item.count, 5)

  assert.deepEqual(pickCommit('  ', [], -1, nameOf), { kind: 'none', name: '' })
  assert.deepEqual(pickCommit('新名字', [], -1, nameOf), { kind: 'create', name: '新名字' })
})

test('pickHint：提示与回车决定一致，没命中才说「回车自动创建」', () => {
  assert.equal(pickHint({ kind: 'none', name: '' }, false), null)
  assert.deepEqual(pickHint({ kind: 'pick', item: rows[0], name: '设计' }, true), { kind: 'choose', name: '设计' })
  assert.deepEqual(pickHint({ kind: 'reuse', item: rows[2], name: 'AI' }, true), { kind: 'reuse', name: 'AI' })
  assert.deepEqual(pickHint({ kind: 'create', name: '测试' }, true), { kind: 'create', name: '测试' })
  assert.deepEqual(pickHint({ kind: 'create', name: '别的' }, false), { kind: 'create-only', name: '别的' })
})
