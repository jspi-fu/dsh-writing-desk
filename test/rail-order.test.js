// 缩略图那排分三段:本周 / 其余已排期 / 未排期。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { railOrder } from '../client/rail-order.js'
import { nextSlot } from '../client/schedule-time.js'

const NOW = new Date(2026, 10, 25, 12)
const item = (id, scheduledAt, at) => ({ type: 'item', id, at, item: { id, scheduledAt } })
const capsule = (id, times, at) => ({ type: 'capsule', id, at, members: times.map((time, index) => ({ id: `m${index}`, scheduledAt: time })) })

test('已排期分本周与其余已排期,未排期接在最后', () => {
  const entries = [
    item('unscheduled', null, '2026-11-24T10:00:00.000Z'),
    item('next-week', '2026-12-01T09:00:00.000Z', '2026-11-01T10:00:00.000Z'),
    item('this-week', '2026-11-24T09:00:00.000Z', '2026-11-02T10:00:00.000Z'),
    item('overdue', '2026-11-22T09:00:00.000Z', '2026-11-03T10:00:00.000Z'),
  ]
  const { list, cuts } = railOrder(entries, NOW)
  assert.deepEqual(list.map(entry => entry.id), ['this-week', 'overdue', 'next-week', 'unscheduled'])
  assert.deepEqual(cuts, [1, 3])
})

test('胶囊按最早成员归段;没有成员排期就落到未排期', () => {
  const entries = [
    capsule('cap-next-week', [null, '2026-12-02T09:00:00.000Z'], '2026-11-01T10:00:00.000Z'),
    item('this-week', '2026-11-23T09:00:00.000Z', '2026-11-02T10:00:00.000Z'),
    capsule('cap-none', [null, null], '2026-11-03T10:00:00.000Z'),
  ]
  const { list, cuts } = railOrder(entries, NOW)
  assert.deepEqual(list.map(entry => entry.id), ['this-week', 'cap-next-week', 'cap-none'])
  assert.deepEqual(cuts, [1, 2])
})

test('空分组由界面省略,cuts 仍能准确切出非空段', () => {
  assert.deepEqual(railOrder([item('a', null, '2026-11-18T10:00:00.000Z')], NOW).cuts, [0, 0])
  assert.deepEqual(railOrder([item('a', '2026-11-24T09:00:00.000Z')], NOW).cuts, [1, 1])
  assert.deepEqual(railOrder([item('a', '2026-12-01T09:00:00.000Z')], NOW).cuts, [0, 1])
  assert.deepEqual(railOrder([], NOW).list, [])
})

test('nextSlot:今天 20:00 前排今天,过后排明天 09:00;指定未来日仍 20:00', () => {
  const before = new Date(2026, 10, 26, 19, 30)
  const tonight = nextSlot(before)
  assert.equal(tonight.getDate(), 26)
  assert.equal(tonight.getHours(), 20)
  const after = new Date(2026, 10, 26, 21, 0)
  const tomorrow = nextSlot(after)
  assert.equal(tomorrow.getDate(), 27)
  assert.equal(tomorrow.getHours(), 9)
  const future = nextSlot(after, new Date(2026, 10, 28))
  assert.equal(future.getDate(), 28)
  assert.equal(future.getHours(), 20)
})

test('同一周同一时刻的两张卡:新的排前面,顺序稳定不随墙上排序跳', () => {
  const entries = [
    item('old', '2026-11-24T09:00:00.000Z', '2026-11-20T10:00:00.000Z'),
    item('new', '2026-11-24T09:00:00.000Z', '2026-11-21T10:00:00.000Z'),
  ]
  assert.deepEqual(railOrder(entries, NOW).list.map(entry => entry.id), ['new', 'old'])
  assert.deepEqual(railOrder([...entries].reverse(), NOW).list.map(entry => entry.id), ['new', 'old'])
})
