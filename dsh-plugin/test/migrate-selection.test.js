import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupCount, initialMigrateState, isGroupOn, migrateSelectionPayload, toggleEntry, toggleGroup, toggleIdeasSection } from '../client/migrate-selection.js'

const ROWS = {
  items: [{ key: '0', name: 'A' }, { key: '1', name: 'S', sample: true }],
  schedule: [{ key: '0', name: 'A' }, { key: '1', name: 'S', sample: true }],
}

test('默认灵感与排期两组全开,示例行不算进勾选', () => {
  const state = initialMigrateState(ROWS)
  for (const group of ['items', 'schedule']) assert.equal(isGroupOn(state, group), true)
  assert.deepEqual([...state.picked.items], ['0'])
  assert.deepEqual([...state.picked.schedule], ['0'])
  assert.equal(groupCount(state, 'items'), 1)
  assert.equal(groupCount(state, 'schedule'), 1)
})

test('点整组会关掉并清空,再点一次恢复全选', () => {
  let state = initialMigrateState(ROWS)
  state = toggleGroup(state, 'items', ROWS)
  assert.equal(isGroupOn(state, 'items'), false)
  assert.equal(state.picked.items.size, 0)
  assert.equal(state.enabled.schedule, false, '不搬灵感时排期一起关')
  state = toggleGroup(state, 'items', ROWS)
  assert.equal(isGroupOn(state, 'items'), true)
  assert.deepEqual([...state.picked.items], ['0'])
})

test('灵感和排期一起开关时两组都恢复', () => {
  let state = initialMigrateState(ROWS)
  state = toggleIdeasSection(state, ROWS)
  assert.equal(isGroupOn(state, 'items'), false)
  assert.equal(isGroupOn(state, 'schedule'), false)
  state = toggleIdeasSection(state, ROWS)
  assert.equal(isGroupOn(state, 'items'), true)
  assert.equal(isGroupOn(state, 'schedule'), true)
  assert.deepEqual([...state.picked.schedule], ['0'])
})

test('逐条勾掉一条后组仍然开着,但载荷里少了这条', () => {
  let state = initialMigrateState(ROWS)
  state = toggleEntry(state, 'items', '0')
  assert.equal(isGroupOn(state, 'items'), false, '只剩示例行没勾时整组不再生效')
  state = toggleEntry(state, 'items', '0')
  assert.equal(isGroupOn(state, 'items'), true)
  const { selection, selectionIds } = migrateSelectionPayload(state)
  assert.deepEqual(Object.keys(selection).sort(), ['items', 'schedule'])
  assert.equal(selection.items, true)
  assert.equal(selection.schedule, true)
  assert.deepEqual(selectionIds.items, ['0'])
  assert.deepEqual(selectionIds.schedule, ['0'])
})

test('排期可以逐条取消,载荷里不再包含这条排期', () => {
  let state = toggleEntry(initialMigrateState(ROWS), 'schedule', '0')
  const first = migrateSelectionPayload(state)
  assert.equal(first.selection.schedule, false, '排期一个都没勾时不再迁移排期')
  assert.deepEqual(first.selectionIds.schedule, [])
  state = toggleEntry(state, 'schedule', '0')
  const second = migrateSelectionPayload(state)
  assert.equal(second.selection.schedule, true)
  assert.deepEqual(second.selectionIds.schedule, ['0'])
})

test('关闭灵感组时排期不单独迁移', () => {
  const state = toggleGroup(initialMigrateState(ROWS), 'items', ROWS)
  const { selection } = migrateSelectionPayload(state)
  assert.equal(selection.items, false)
  assert.equal(selection.schedule, false)
  for (const removed of ['taxonomy', 'angles', 'people', 'styles']) assert.equal(removed in selection, false)
})

test('空组也能勾选/取消,不会因为 0 条就一直显示未选中', () => {
  const empty = { items: [], schedule: [] }
  let state = initialMigrateState(empty)
  assert.equal(isGroupOn(state, 'items'), true, '空灵感组默认也是勾选的')
  state = toggleGroup(state, 'items', empty)
  assert.equal(isGroupOn(state, 'items'), false, '点一下能取消')
  state = toggleGroup(state, 'items', empty)
  assert.equal(isGroupOn(state, 'items'), true, '再点一下能恢复')
  const { selection, selectionIds } = migrateSelectionPayload(state)
  assert.equal(selection.items, true)
  assert.deepEqual(selectionIds.items, [])
})

test('Host 没给逐条清单时仍能按组开关,且不发 selectionIds', () => {
  const state = initialMigrateState({})
  assert.equal(isGroupOn(state, 'items'), true)
  assert.equal(groupCount(state, 'items'), null)
  const off = toggleGroup(state, 'items', {})
  assert.equal(isGroupOn(off, 'items'), false)
  const payload = migrateSelectionPayload(state)
  assert.deepEqual(payload.selectionIds, {})
  assert.equal(payload.selection.items, true)
  assert.equal(payload.selection.schedule, true)
})