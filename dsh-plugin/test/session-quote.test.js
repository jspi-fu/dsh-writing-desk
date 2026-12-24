import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { getDesk, setDesk } from '../client/desk.js'
import { addReferenceToCurrentSession, referenceText, setComposer, setSessionWorkspace } from '../client/session-link.js'

const ids = ['a', 'b']
beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  setSessionWorkspace(null)
  setComposer(null)
  setDesk({ state: { items: ids.map(id => ({ id, title: id })), capsules: [], works: [] }, toast: null })
})

test('旧宿主缺少可读镜像不写草稿，空串和全部原始空白均能安全追加', () => {
  const writes = []
  const setDraft = value => writes.push(value)
  for (const getDraft of [undefined, () => undefined, () => null, () => ({}), () => { throw Error('offline') }]) {
    setComposer({ setDraft, getDraft })
    assert.ok(!addReferenceToCurrentSession(ids))
    assert.equal(getDesk().toast.error, true)
    assert.match(getDesk().toast.text, /草稿/)
    assert.deepEqual(writes, [])
  }
  for (const draft of ['', ' \t\r\n', '原稿  \n\t']) {
    setComposer({ setDraft, getDraft: () => draft })
    assert.ok(addReferenceToCurrentSession(ids))
    assert.equal(writes.at(-1), draft + (draft === '' ? '' : '\n\n') + referenceText(ids))
  }
})

test('当前会话逐项确认，全部被拒或部分被拒只重试余项，不把重试投到别的会话', () => {
  const calls = []
  let admitted = 0
  const handle = { sessionId: 'A', insertQuote(_text, { title }) {
    calls.push(title)
    if (title === 'b' && admitted === 1) throw Error('busy')
    return admitted > (title === 'a' ? 0 : 1)
  } }
  setComposer(handle)
  assert.ok(!addReferenceToCurrentSession(ids))
  assert.match(getDesk().toast.text, /未插入/)
  admitted = 1
  assert.equal(getDesk().toast.retry(), false)
  assert.match(getDesk().toast.text, /1.*2/)
  const retry = getDesk().toast.retry
  setComposer({ sessionId: 'B', insertQuote() { assert.fail('wrong session') } })
  assert.equal(retry(), false)
  assert.deepEqual(calls, ['a', 'b', 'a', 'b'])
  setComposer(handle)
  admitted = 2
  assert.ok(retry())
  assert.deepEqual(calls, ['a', 'b', 'a', 'b', 'b'])
  assert.ok(retry())
  assert.deepEqual(calls, ['a', 'b', 'a', 'b', 'b'])
  assert.equal(getDesk().toast.error, false)
})
