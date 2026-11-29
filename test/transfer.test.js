// 数据导入的领域测试：按 id 合并、默认排除示例行、清理胶囊里的悬空引用。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { importData, DATA_COLLECTIONS } from '../src/transfer.js'

function payload() {
  return {
    format: 'dsh-writing-desk',
    version: 1,
    data: {
      items: [
        { id: 'a', title: '我的灵感', sample: false },
        { id: 'b', title: '示例灵感', sample: true },
      ],
      capsules: [{ id: 'c1', name: '胶囊', itemIds: ['a', 'b', 'missing'] }],
      works: [], people: [], angles: [], skills: [], styles: [],
    },
  }
}

test('默认导入跳过示例数据，按 id 去重，并清掉悬空引用', () => {
  const state = { items: [{ id: 'a', title: '已有' }], capsules: [] }
  const added = importData(state, payload())
  assert.deepEqual(Object.keys(added).sort(), [...DATA_COLLECTIONS].sort())
  assert.equal(added.items, 0, '同 id 不重复导入')
  assert.deepEqual(state.items.map(row => row.id), ['a'])
  assert.deepEqual(state.capsules[0].itemIds, ['a'], '示例和缺失的引用都不留')
})

test('包含示例数据时连示例行一起导入，重复运行不重复添加', () => {
  const state = { items: [], capsules: [] }
  const first = importData(state, payload(), { includeSamples: true })
  assert.equal(first.items, 2)
  assert.deepEqual(state.items.map(row => row.id), ['a', 'b'])
  assert.deepEqual(state.capsules[0].itemIds, ['a', 'b'])
  const second = importData(state, payload(), { includeSamples: true })
  assert.equal(second.items, 0)
  assert.equal(state.items.length, 2)
})
