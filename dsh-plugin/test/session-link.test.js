import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { getDesk, setDesk } from '../client/desk.js'
import { openExistingSession, openStyleSession, openStyleSessionFromWorks, openWritingSession, setComposer, setSessionWorkspace } from '../client/session-link.js'

const ids = ['a', 'b']
const work = { id: 'w', current: { title: 'W' }, sessionIds: ['previous'] }
let links
beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  links = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    links.push(...JSON.parse(init.body).ops)
    return Response.json({})
  })
  setSessionWorkspace(null)
  setComposer(null)
  setDesk({ state: { items: ids.map(id => ({ id, title: id })), capsules: [], works: [work] }, toast: null })
})

function dock(sessionId, accept = () => true) {
  const calls = [], gesture = []
  const handle = { sessionId, getDraft: () => '', setDraft() { throw Error('draft replacement forbidden') }, insertQuote(text, summary) { calls.push(summary.title); return accept(text, summary) },
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }), insertText(text) { gesture.push(text); return true } }
  setComposer(handle)
  return { handle, calls, gesture }
}

const settle = () => new Promise(resolve => setImmediate(resolve))
const later = () => { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no }); return { promise, resolve, reject } }

for (const workId of [undefined, 'w']) {
  test(`慢切换、异步拒绝与重试只投递到宿主确认的目标，workId=${workId}`, async t => {
    let start = later()
    const prompts = []
    setSessionWorkspace({ startSession(id, options) { prompts.push(options); return start.promise } })
    const old = dock('old')
    const opening = openWritingSession({ itemIds: ids, workId })
    t.mock.timers.tick(1800)
    assert.deepEqual(old.calls, [])
    start.reject(Error('host refused'))
    assert.equal(await opening, false)
    assert.match(getDesk().toast.text, /host refused/)
    start = later()
    const retry = getDesk().toast.retry()
    const wrong = dock('other')
    start.resolve({ sessionId: 'new' })
    await settle()
    t.mock.timers.tick(2200)
    assert.deepEqual(wrong.calls, [])
    const target = dock('new')
    assert.equal(await retry, true)
    const titles = workId ? ['W', 'a', 'b'] : ids
    assert.deepEqual(target.calls, titles)
    setComposer(target.handle)
    t.mock.timers.tick(5000)
    assert.deepEqual(target.calls, titles)
    assert.deepEqual(target.gesture, [])
    assert.deepEqual(prompts, Array(2).fill({ agentPreset: 'writing', prompt: '/writing-desk-craft', whenDraftExists: 'append' }))
    assert.deepEqual(links, workId ? [{ op: 'link_work_session', id: 'w', sessionId: 'new' }] : [])
  })
}

test('真实 openWorkspace 先选 writing preset，resolve 且 dock ID 匹配才插手势；部分保留到自动或手动重试', async t => {
  const nav = later()
  let confirm, opens = 0, ready = false
  setSessionWorkspace({ startSession() { assert.fail('unaddressed start') }, openWorkspace(id, cb, options) {
    opens++
    assert.equal(id, 'ws')
    assert.deepEqual(options, { agentPreset: 'writing' })
    confirm = cb
    return nav.promise
  } }, id => id === 'old' ? 'ws' : null)
  const old = dock('old')
  const opening = openStyleSession('paste', { name: 'My card' })
  confirm('new')
  const target = dock('new', (_text, row) => { if (row.title === 'My card' && !ready) throw Error('editor busy'); return true })
  assert.deepEqual(target.calls, [])
  nav.resolve()
  await settle()
  for (let i = 0; i < 5; i++) t.mock.timers.tick(500)
  assert.deepEqual(old.calls, [])
  assert.deepEqual(target.gesture.map(x => x.trim()), ['/writing-desk-distill'])
  assert.equal(target.calls.filter(x => x !== 'My card').length, 1)
  assert.match(getDesk().toast.text, /1.*2/)
  ready = true
  assert.ok(await getDesk().toast.retry())
  assert.equal(await opening, true)
  assert.equal(opens, 1)
  assert.equal(target.gesture.length, 1)
  assert.equal(target.calls.filter(x => x !== 'My card').length, 1)
  assert.equal(target.calls.at(-1), 'My card')
  assert.deepEqual(links, [])
})

test('openWorkspace 给了 ID 后拒绝，已挂目标也不收任何内容；重试不复用失败回执', async () => {
  let refuse = true
  const old = dock('old')
  let target
  setSessionWorkspace({ async openWorkspace(_id, before) {
    before('confirmed')
    target = dock('confirmed')
    if (refuse) throw Error('selection failed')
  } }, () => 'ws')
  assert.equal(await openWritingSession({ itemIds: ids, workId: 'w' }), false)
  assert.match(getDesk().toast.text, /selection failed/)
  assert.deepEqual([...old.calls, ...old.gesture, ...target.calls, ...target.gesture, ...links], [])
  refuse = false
  assert.ok(await getDesk().toast.retry())
  assert.deepEqual(target.calls, ['W', ...ids])
  assert.equal(target.gesture.length, 1)
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'confirmed' }])
})

test('第二次交接完成后，第一次导航的迟到回执不能改任一草稿或覆盖结果', async () => {
  const first = later()
  let launches = 0
  const old = dock('old')
  setSessionWorkspace({ async openWorkspace(_id, before) {
    if (++launches === 1) { await first.promise; before('old') }
    else before('selected')
  } }, () => 'ws')
  const obsolete = openWritingSession({ itemIds: ids, workId: 'w' })
  const current = openStyleSession('sample')
  const selected = dock('selected')
  assert.ok(await current)
  const feedback = getDesk().toast
  first.resolve()
  assert.equal(await obsolete, false)
  assert.equal(getDesk().toast, feedback)
  assert.equal(selected.gesture.length, 1)
  assert.deepEqual(selected.calls, ['6 字'])
  assert.deepEqual([...old.gesture, ...old.calls, ...links], [])
})

test('复用同一个已确认空会话无需重挂 dock；只写一次手势和作品签', async () => {
  const target = dock('blank')
  setSessionWorkspace({ startSession() { assert.fail() }, async openWorkspace(_id, before) { before('blank') } }, () => 'ws')
  assert.ok(await openStyleSessionFromWorks(['w']))
  assert.deepEqual(target.gesture.map(x => x.trim()), ['/writing-desk-distill'])
  assert.deepEqual(target.calls, ['W'])
})

test('已选中的富草稿按宿主编辑坐标插在选区之后，不覆盖文字或已存在的引用签', async () => {
  const actions = []
  const span = { start: 0, end: 2, draftRev: 9 }
  setComposer({ sessionId: 'blank', getDraft: () => '已存在的长引用签和正文', captureInsertion: () => span,
    insertText(text, receipt) { actions.push({ text, receipt }); return true }, insertQuote() { return true } })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('blank') } }, () => 'ws')
  assert.ok(await openWritingSession(ids))
  assert.deepEqual(actions, [{ text: '\n\n/writing-desk-craft ', receipt: { start: 2, end: 2, draftRev: 9 } }])
  assert.deepEqual(span, { start: 0, end: 2, draftRev: 9 })
})

test('导航被替代或服务卸载后，迟到的目标及旧 disposer 均不可写', async () => {
  const target = dock('blank')
  const service = { startSession() { assert.fail() }, async openWorkspace() {} }
  const dispose = setSessionWorkspace(service, () => 'ws')
  assert.equal(await openWritingSession(ids), false)
  assert.match(getDesk().toast.text, /确认|切换/)
  const nav = later()
  service.openWorkspace = async (_id, before) => { await nav.promise; before('blank') }
  const opening = openWritingSession(ids)
  dispose()
  nav.resolve()
  assert.equal(await opening, false)
  assert.deepEqual(target.calls, [])
  assert.deepEqual(target.gesture, [])
  const replacement = { startSession() { assert.fail() }, async openWorkspace(_id, cb) { cb('blank') } }
  setSessionWorkspace(replacement, () => 'ws')
  dispose()
  assert.ok(await openWritingSession(ids))
  assert.deepEqual(target.calls, ids)
})

test('旧宿主和未挂载 dock 均走 append 文本；void 返回不冒充已送达，不留下跨会话补投', async () => {
  const requests = []
  setSessionWorkspace({ startSession(_id, opts) { requests.push(opts) } })
  assert.equal(await openWritingSession({ workId: 'w' }), false)
  assert.match(requests[0].prompt, /^\/writing-desk-craft\n\n[\s\S]*\(w\)/)
  assert.equal(requests[0].whenDraftExists, 'append')
  assert.doesNotMatch(getDesk().toast.text, /放在了输入框|已插入/)
  assert.deepEqual(dock('unrelated').calls, [])
  setComposer({ sessionId: 'old', setDraft() { assert.fail('current composer write') } })
  setSessionWorkspace({ async startSession(_id, opts) { requests.push(opts); return 'signed' } })
  assert.ok(await openStyleSessionFromWorks(['w']))
  assert.match(requests[1].prompt, /^\/writing-desk-distill\n\n.*\(w\).*previous/)
  assert.deepEqual(links, [])
})

test('有引用接口但 startSession 返回 void 时，绝不允许新挂载或原 dock 猜领签', async t => {
  let opts
  const old = dock('old')
  setSessionWorkspace({ startSession(_id, options) { opts = options } })
  assert.equal(await openWritingSession(ids), false)
  assert.equal(opts.prompt, '/writing-desk-craft')
  const other = dock('other')
  t.mock.timers.tick(30000)
  assert.deepEqual(old.calls, [])
  assert.deepEqual(other.calls, [])
  assert.match(getDesk().toast.text, /确认/)
})

test('回到既有会话异步失败可重试；成功不绑定、不投递材料', async () => {
  const target = dock('s')
  let fail = true
  setSessionWorkspace({ startSession() { assert.fail() }, async openSession(id) { assert.equal(id, 's'); if (fail) throw Error('offline') } })
  assert.equal(await openExistingSession('s', { workId: 'w' }), false)
  assert.match(getDesk().toast.text, /offline/)
  fail = false
  assert.equal(await getDesk().toast.retry(), true)
  assert.deepEqual(links, [])
  assert.deepEqual(target.calls, [])
})
