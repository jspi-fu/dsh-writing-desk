// 迁移勾选的纯逻辑测试：点整组、点单条、Host 没给逐条清单时的退化行为。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupCount, initialMigrateState, isGroupOn, migrateSelectionPayload, toggleEntry, toggleGroup } from '../client/migrate-selection.js'

const ROWS = {
  items: [{ key: '0', name: 'A' }, { key: '1', name: 'S', sample: true }],
  schedule: [{ key: '0', name: 'A' }, { key: '1', name: 'S', sample: true }],
  angles: [{ key: '0', name: '角度' }],
  people: [{ key: '0', name: '读者' }],
  styles: [{ key: '0', name: '风格' }],
}

test('默认四组全开，示例行不算进勾选', () => {
  const state = initialMigrateState(ROWS)
  for (const group of ['items', 'schedule', 'taxonomy', 'styles']) assert.equal(isGroupOn(state, group), true)
  assert.deepEqual([...state.picked.items], ['0'])
  assert.equal(groupCount(state, 'items'), 1)
})

test('点整组会关掉并清空，再点一次恢复全选', () => {
  let state = initialMigrateState(ROWS)
  state = toggleGroup(state, 'items', ROWS)
  assert.equal(isGroupOn(state, 'items'), false)
  assert.equal(state.picked.items.size, 0)
  assert.equal(state.enabled.schedule, false, '不搬灵感时排期一起关')
  state = toggleGroup(state, 'items', ROWS)
  assert.equal(isGroupOn(state, 'items'), true)
  assert.deepEqual([...state.picked.items], ['0'])
})

test('逐条勾掉一条后组仍然开着，但载荷里少了这条', () => {
  let state = initialMigrateState(ROWS)
  state = toggleEntry(state, 'items', '0')
  assert.equal(isGroupOn(state, 'items'), false, '只剩示例行没勾时整组不再生效')
  state = toggleEntry(state, 'items', '0')
  assert.equal(isGroupOn(state, 'items'), true)
  const { selection, selectionIds } = migrateSelectionPayload(state)
  assert.equal(selection.items, true)
  assert.equal(selection.taxonomy, true)
  assert.equal(selection.angles, true)
  assert.equal(selection.people, true)
  assert.deepEqual(selectionIds.items, ['0'])
})

test('角度与读者是一组：关掉整组两个字段都关', () => {
  const state = toggleGroup(initialMigrateState(ROWS), 'taxonomy', ROWS)
  const { selection } = migrateSelectionPayload(state)
  assert.equal(selection.taxonomy, false)
  assert.equal(selection.angles, false)
  assert.equal(selection.people, false)
})

test('角度全清但保留读者仍迁移所选内容；逐条清空后点整组恢复', () => {
  let state = toggleEntry(initialMigrateState(ROWS), 'angles', '0')
  const { selection, selectionIds } = migrateSelectionPayload(state)
  assert.equal(selection.people, true)
  assert.deepEqual(selectionIds.people, ['0'])
  assert.deepEqual(selectionIds.angles, [])
  state = toggleEntry(state, 'people', '0')
  assert.equal(isGroupOn(state, 'taxonomy'), false)
  state = toggleGroup(state, 'taxonomy', ROWS)
  assert.equal(isGroupOn(state, 'taxonomy'), true)
  assert.equal(groupCount(state, 'taxonomy'), 2)
})

test('空组也能勾选/取消，不会因为 0 条就一直显示未选中', () => {
  const empty = { items: [], schedule: [], angles: [], people: [], styles: [] }
  let state = initialMigrateState(empty)
  assert.equal(isGroupOn(state, 'items'), true, '空灵感组默认也是勾选的')
  assert.equal(isGroupOn(state, 'taxonomy'), true)
  assert.equal(isGroupOn(state, 'styles'), true)
  state = toggleGroup(state, 'items', empty)
  assert.equal(isGroupOn(state, 'items'), false, '点一下能取消')
  state = toggleGroup(state, 'items', empty)
  assert.equal(isGroupOn(state, 'items'), true, '再点一下能恢复')
  const { selection, selectionIds } = migrateSelectionPayload(state)
  assert.equal(selection.items, true)
  assert.deepEqual(selectionIds.items, [])
})

test('Host 没给逐条清单时仍能按组开关，且不发 selectionIds', () => {
  const state = initialMigrateState({})
  assert.equal(isGroupOn(state, 'items'), true)
  assert.equal(groupCount(state, 'items'), null)
  const off = toggleGroup(state, 'styles', {})
  assert.equal(isGroupOn(off, 'styles'), false)
  const payload = migrateSelectionPayload(state)
  assert.deepEqual(payload.selectionIds, {})
  assert.equal(payload.selection.items, true)
})
