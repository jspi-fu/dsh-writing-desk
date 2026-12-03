import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorState } from '@codemirror/state'
import { addCapsuleMembers, dispatchPublish, getDesk, setDesk } from '../client/desk.js'
import { fenceIndex, fenceOpenBefore } from '../client/fence-state.js'
import { readAcked, saveAcked } from '../client/reminder-storage.js'

const capsule = { id: 'c', itemIds: ['a', 'b'] }
test('capsule picker stays open on network and domain errors, closes and refreshes on a matching receipt', async t => {
  const picked = ['d'], initial = { capsules: [capsule] }
  const updated = { capsules: [{ ...capsule, itemIds: ['a', 'b', 'd'] }] }
  setDesk({ capsuleAdd: 'c', state: initial })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let reply
  const receipt = { kind: 'capsule', target: 'c', text: 'ok' }
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.deepEqual(JSON.parse(init.body).ops, [{ op: 'update_capsule', id: 'c', itemIds: ['a', 'b', 'd'] }])
    if (!reply) throw Error('offline')
    return Response.json(reply)
  })
  for (reply of [null, { state: initial, errors: ['refused'], receipts: [receipt] }, { state: initial, receipts: [] }, { state: initial, receipts: [{ ...receipt, target: 'other' }] }]) {
    await addCapsuleMembers(capsule, picked)
    assert.equal(getDesk().capsuleAdd, 'c')
    assert.deepEqual(picked, ['d'])
  }
  reply = { state: updated, errors: [], receipts: [receipt] }
  await addCapsuleMembers(capsule, picked)
  assert.equal(getDesk().capsuleAdd, null)
  assert.deepEqual(getDesk().state, updated)
})

test('dispatch installs only a confirmed enqueue response for the current work', async t => {
  const initial = { items: [], capsules: [], works: [{ id: 'work', current: { rev: 1 } }] }
  setDesk({ state: initial })
  let reply
  t.mock.method(globalThis, 'fetch', async () => Response.json(reply))
  for (reply of [{}, { operationId: 'op' }, { state: initial, operationId: ' ' }, { operationId: 'op', state: { works: [] } }, { operationId: 'op', state: { ...initial, works: [{ id: 'other' }] } }]) {
    assert.equal(await dispatchPublish('work', ['weixin']), null)
    assert.equal(getDesk().state, initial)
  }
  reply = { operationId: 'op', state: { ...initial, works: [{ id: 'work', current: { rev: 2 } }] } }
  assert.deepEqual(await dispatchPublish('work', ['weixin']), reply)
  assert.deepEqual(getDesk().state, reply.state)
})

test('acknowledgements survive reload and undo, bound history and tolerate unavailable storage', t => {
  const rows = new Map(), key = 'md.reminder.acked'
  const storage = { getItem: k => rows.get(k) ?? null, setItem: (k, v) => rows.set(k, v) }
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => { if (old) Object.defineProperty(globalThis, 'window', old); else delete globalThis.window })
  globalThis.window = { localStorage: storage }
  const all = new Set(Array.from({ length: 121 }, (_, i) => `item:${i}@today`))
  saveAcked(all)
  const loaded = readAcked()
  assert.deepEqual([...loaded], [...all].slice(1))
  loaded.delete('item:23@today')
  saveAcked(loaded)
  assert.deepEqual(readAcked(), loaded)
  for (const broken of ['{', 'null', '"text"', '{"map":true}']) {
    rows.set(key, broken)
    assert.deepEqual(readAcked(), new Set())
  }
  rows.set(key, '["ok",17,null,{}]')
  assert.deepEqual([...readAcked()], ['ok'])
  globalThis.window = { get localStorage() { throw Error('denied') } }
  assert.deepEqual(readAcked(), new Set())
  assert.doesNotThrow(() => saveAcked(all))
})

const editor = text => EditorState.create({ doc: text, extensions: [fenceIndex] })
const inFence = (state, line, frontmatter = 0) => fenceOpenBefore(state, state.doc.line(line), frontmatter)

test('any viewport inside a long fence is code; edits to either delimiter take effect immediately', () => {
  let s = editor(['```js', ...Array(1000).fill('# code'), '```', '# heading'].join('\n'))
  for (const n of [2, 400, 405, 1001, 1002]) assert.equal(inFence(s, n), true)
  assert.equal(inFence(s, 1003), false)
  s = s.update({ changes: [{ from: 0, to: 3, insert: 'x' }, { from: s.doc.line(600).from, insert: '```\n' }] }).state
  assert.equal(inFence(s, 405), false)
  assert.equal(inFence(s, 601), true)
  assert.equal(inFence(s, 1004), false)
  const close = s.doc.line(1003)
  s = s.update({ changes: { from: close.from, to: close.to } }).state
  assert.equal(inFence(s, 1004), true)
  const f = editor('---\n```\n---\n# outside\n```ts\ninside')
  assert.equal(inFence(f, 4, 3), false)
  assert.equal(inFence(f, 6, 3), true)
})

test('incremental fence index agrees with a fresh parse across disjoint edits and merged lines', () => {
  let s = editor('one\n```\ntwo\n```\nend\n'), seed = 19
  const draw = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n }
  for (let i = 0; i < 500; i++) {
    const positions = Array.from({ length: 4 }, () => draw(s.doc.length + 1)).sort((a, b) => a - b)
    const inserts = ['\n', '```', ' ```x\n', '', 'x', '\n\n', 'x\n```\nx']
    const changes = [0, 2].map(j => ({ from: positions[j], to: positions[j + 1], insert: inserts[draw(inserts.length)] }))
    s = s.update({ changes }).state
    const expected = []
    for (let n = 1; n <= s.doc.lines; n++) if (/^\s*```/.test(s.doc.line(n).text)) expected.push(s.doc.line(n).from)
    assert.deepEqual(s.field(fenceIndex), expected)
  }
})
