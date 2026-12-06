import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptDispatchGroup, beginDispatch, canQueueDispatch, dispatchGroups, observeDispatchReceipts } from '../client/dispatch-progress.js'
import { MAX_DISPATCH_TARGETS } from '../src/platforms.js'

const platforms = ['zhihu', 'weixin', 'cms_qa']
const stages = rows => Object.fromEntries(rows.map(row => [row.platform, row.status]))
const receipt = (operationId, platform, ok) => ({ operationId, platform, ok, at: '2026-01-01T00:00:00Z' })

test('one HTML request for WeChat, one Markdown request for every other selected platform', () => {
  assert.deepEqual(dispatchGroups([...platforms, 'zhihu']), [['weixin'], ['zhihu', 'cms_qa']])
  assert.deepEqual(dispatchGroups(['cms_qa', 'zhihu']), [['cms_qa', 'zhihu']])
  assert.deepEqual(dispatchGroups(['weixin']), [['weixin']])
  assert.deepEqual(dispatchGroups([]), [])
})

test('a whole batch of distinct targets fits the history, counting unresolved earlier submissions', () => {
  const ids = Array.from({length: MAX_DISPATCH_TARGETS}, (_, i) => `cms_${i}`)
  assert.equal(canQueueDispatch([], [...ids, ids[0]]), true)
  assert.equal(canQueueDispatch([], [...ids, 'extra']), false)
  const prior = beginDispatch([], ['already'])
  for (const status of ['pending', 'unconfirmed', 'submitting']) {
    prior[0].status = status
    assert.equal(canQueueDispatch(prior, ids), false)
    assert.equal(canQueueDispatch(prior, ids.slice(1)), true)
    assert.equal(canQueueDispatch(prior, ['already']), false)
  }
  assert.equal(canQueueDispatch([{platform:'already', status:'failed'}], ids), true)
})

test('a target removed from the snapshot is not marked pending with the accepted subset', () => {
  const rows = acceptDispatchGroup(beginDispatch([], platforms), platforms, {operationId:'md', platforms:['zhihu']})
  assert.deepEqual(stages(rows), {zhihu:'pending', weixin:'not-queued', cms_qa:'not-queued'})
  assert.equal(canQueueDispatch(rows, ['cms_qa']), true)
})

test('acceptance is per group; only a real matching (operationId, platform) receipt completes a row', () => {
  let rows = beginDispatch([], platforms)
  assert.deepEqual(rows.map(row => row.platform), platforms)
  assert.ok(rows.every(row => row.status === 'submitting'))
  rows = acceptDispatchGroup(rows, ['zhihu', 'cms_qa'], { operationId: 'md' })
  assert.deepEqual(stages(rows), { zhihu: 'pending', weixin: 'submitting', cms_qa: 'pending' })
  rows = acceptDispatchGroup(rows, ['weixin'], { operationId: 'html' })
  assert.equal(observeDispatchReceipts(rows, [receipt('old', 'zhihu', true), receipt(undefined, 'weixin', true), receipt('md', 'weixin', true), receipt('html', 'weixin', 'true')]), rows)
  const wx = receipt('html', 'weixin', true)
  rows = observeDispatchReceipts(rows, [wx])
  assert.deepEqual(stages(rows), { zhihu: 'pending', weixin: 'succeeded', cms_qa: 'pending' })
  const failure = receipt('md', 'zhihu', false)
  rows = observeDispatchReceipts(rows, [failure])
  assert.deepEqual(stages(rows), { zhihu: 'failed', weixin: 'succeeded', cms_qa: 'pending' })
  assert.equal(rows.find(row => row.platform === 'weixin').receipt, wx, 'bounded host history may rotate after a receipt arrived')
  rows = beginDispatch(rows, ['zhihu'], true)
  rows = acceptDispatchGroup(rows, ['zhihu'], { operationId: 'retry' })
  assert.equal(observeDispatchReceipts(rows, [failure]), rows, 'the old failure cannot resolve the retry')
  rows = observeDispatchReceipts(rows, [receipt('retry', 'zhihu', true), receipt('md', 'cms_qa', true)])
  assert.deepEqual(stages(rows), { zhihu: 'succeeded', weixin: 'succeeded', cms_qa: 'succeeded' })
})

test('a lost submission response is unconfirmed, never failed or successful by inference', () => {
  for (const response of [null, {}, { operationId: ' ' }]) {
    const rows = acceptDispatchGroup(beginDispatch([], platforms), ['weixin'], response)
    assert.equal(stages(rows).weixin, 'unconfirmed')
    assert.equal(observeDispatchReceipts(rows, [receipt(undefined, 'weixin', true), receipt('other', 'weixin', false)]), rows)
  }
})

test('a new selection keeps outstanding rows, but excludes unrelated historical success', () => {
  let rows = acceptDispatchGroup(beginDispatch([], ['weixin', 'zhihu']), ['weixin', 'zhihu'], { operationId: 'first' })
  rows = observeDispatchReceipts(rows, [receipt('first', 'weixin', true)])
  rows = beginDispatch(rows, ['cms_qa'])
  assert.deepEqual(stages(rows), { zhihu: 'pending', cms_qa: 'submitting' })
})
