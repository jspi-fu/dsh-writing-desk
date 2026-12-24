import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { getDesk, setDesk } from '../client/desk.js'
import { openExistingSession, openProduceSession, openReviewSession, openRewriteSession, openSelectionSession, openStyleSession, openStyleSessionFromWorks, openWritingSession, referenceText, setComposer, setSessionWorkspace } from '../client/session-link.js'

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

test('startSession 已追加但返回 void：只提示已请求，不提供重试或重复补投', async t => {
  let draft = '已有草稿', starts = 0
  const old = dock('old')
  let target
  setSessionWorkspace({ startSession(_id, options) {
    starts++
    draft += `\n\n${options.prompt}`
    target = dock('selected')
  } })
  assert.equal(await openWritingSession({ itemIds: ids, workId: 'w' }), true)
  const feedback = getDesk().toast
  assert.equal(feedback.error, false)
  assert.equal(feedback.retry, null)
  assert.match(feedback.text, /已请求.*确认输入框/)
  assert.doesNotMatch(feedback.text, /已打开|已插入|放在了输入框|重试/)
  setComposer(target.handle)
  t.mock.timers.tick(30000)
  assert.equal(starts, 1)
  assert.equal(draft.match(/\/writing-desk-craft/g).length, 1)
  assert.equal(draft.match(/《a》\(a\)/g).length, 1)
  assert.equal(draft.match(/《b》\(b\)/g).length, 1)
  assert.deepEqual([...old.calls, ...old.gesture, ...target.calls, ...target.gesture, ...links], [])
})

for (const workId of [undefined, 'w']) {
  test(`startSession 异步拒绝不重放可能已追加的请求，workId=${workId}`, async t => {
    const start = later()
    const prompts = []
    setSessionWorkspace({ startSession(_id, options) { prompts.push(options); return start.promise } })
    const old = dock('old')
    const opening = openWritingSession({ itemIds: ids, workId })
    t.mock.timers.tick(1800)
    assert.deepEqual(old.calls, [])
    start.reject(Error('host refused'))
    assert.equal(await opening, false)
    assert.match(getDesk().toast.text, /host refused/)
    assert.match(getDesk().toast.text, /先检查输入框/)
    assert.equal(getDesk().toast.error, true)
    assert.equal(getDesk().toast.retry, null)
    const wrong = dock('other')
    t.mock.timers.tick(2200)
    assert.deepEqual([...old.calls, ...old.gesture, ...wrong.calls, ...wrong.gesture, ...links], [])
    assert.equal(prompts.length, 1)
    for (const prompt of prompts) {
      assert.equal(prompt.agentPreset, 'writing')
      assert.equal(prompt.whenDraftExists, 'append')
      assert.match(prompt.prompt, /^\/writing-desk-craft\n\n引用素材:/)
      assert.ok(prompt.prompt.includes('《a》(a)'))
      assert.ok(prompt.prompt.includes('《b》(b)'))
    }
  })
}

test('startSession 追加后同步抛错也不暴露重放入口', async () => {
  const prompts = []
  setSessionWorkspace({ startSession(_id, options) { prompts.push(options.prompt); throw Error('after append') } })
  assert.equal(await openWritingSession(ids), false)
  assert.match(getDesk().toast.text, /after append.*先检查输入框/)
  assert.equal(getDesk().toast.retry, null)
  assert.equal(prompts.length, 1)
  assert.deepEqual(links, [])
})

for (const result of ['new', { sessionId: 'new' }, { id: 'new' }, { session: { id: 'new' } }]) {
  test(`startSession 的非契约返回值不触发第二次 rich 插入或绑定：${JSON.stringify(result)}`, async t => {
    const old = dock('old')
    let target
    let prompt
    setSessionWorkspace({ async startSession(_id, options) { prompt = options.prompt; target = dock('new'); return result } })
    assert.equal(await openWritingSession({ itemIds: ids, workId: 'w' }), true)
    assert.match(prompt, /\/writing-desk-craft[\s\S]*\(w\)[\s\S]*《a》\(a\)[\s\S]*《b》\(b\)/)
    assert.match(getDesk().toast.text, /已请求.*确认输入框/)
    assert.equal(getDesk().toast.retry, null)
    t.mock.timers.tick(30000)
    assert.deepEqual([...old.calls, ...old.gesture, ...target.calls, ...target.gesture, ...links], [])
  })
}

for (const rejected of [false, true]) {
  test(`startSession 迟到的${rejected ? '拒绝' : '返回'}不覆盖后续请求的反馈`, async () => {
    const obsolete = later()
    let starts = 0
    setSessionWorkspace({ startSession() { if (++starts === 1) return obsolete.promise } })
    const first = openWritingSession(ids)
    assert.equal(await openStyleSession('current'), true)
    const feedback = getDesk().toast
    if (rejected) obsolete.reject(Error('obsolete'))
    else obsolete.resolve('not-a-confirmed-id')
    assert.equal(await first, false)
    assert.equal(getDesk().toast, feedback)
    assert.equal(feedback.error, false)
    assert.equal(feedback.retry, null)
    assert.deepEqual(links, [])
  })
}

test('openWorkspace 只认 beforeOpen 的会话 ID，不猜返回值或对象字段', async () => {
  const target = dock('new')
  setSessionWorkspace({ async openWorkspace(_id, before) { before({ sessionId: 'new' }); return 'new' } }, () => 'ws')
  assert.equal(await openWritingSession({ itemIds: ids, workId: 'w' }), false)
  assert.match(getDesk().toast.text, /未能确认目标会话/)
  assert.deepEqual([...target.calls, ...target.gesture, ...links], [])
})

test('纯文本兜底经 connectWorkspace 取得会话并立即登记', async t => {
  const prompts = []
  setSessionWorkspace({ async connectWorkspace() { return 'plain-chat' }, startSession(_id, options) { prompts.push(options) } }, () => 'ws', () => 'ws')
  assert.equal(await openWritingSession({ itemIds: ids, workId: 'w' }), true)
  await settle()
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'plain-chat', draftId: 'general' }])
  assert.equal(prompts.length, 1)
  assert.match(prompts[0].prompt, /^\/writing-desk-craft/)
})

test('未挂载输入框也经 openWorkspace 取得会话并立即登记，随后挂上的输入框补放材料', async t => {
  let confirm
  setSessionWorkspace({ startSession() { assert.fail('unaddressed start') }, openWorkspace(id, before) {
    assert.equal(id, 'ws')
    confirm = before
    return Promise.resolve()
  } }, () => 'ws', () => 'ws')
  const opening = openWritingSession({ itemIds: ids, workId: 'w' })
  confirm('blank')
  await settle()
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'blank', draftId: 'general' }])
  const target = dock('blank')
  t.mock.timers.tick(1000)
  assert.equal(await opening, true)
  assert.equal(target.gesture.length, 1)
  assert.deepEqual(target.calls, ['W', ...ids])
})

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
  assert.deepEqual([...old.calls, ...old.gesture, ...target.calls, ...target.gesture], [])
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'confirmed', draftId: 'general' }])
  refuse = false
  assert.ok(await getDesk().toast.retry())
  assert.deepEqual(target.calls, ['W', ...ids])
  assert.equal(target.gesture.length, 1)
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'confirmed', draftId: 'general' }])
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
  assert.equal(await openWritingSession({ workId: 'w' }), true)
  assert.match(requests[0].prompt, /^\/writing-desk-craft\n\n[\s\S]*\(w\)/)
  assert.equal(requests[0].whenDraftExists, 'append')
  assert.doesNotMatch(getDesk().toast.text, /放在了输入框|已插入/)
  assert.equal(getDesk().toast.error, false)
  assert.equal(getDesk().toast.retry, null)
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
  assert.equal(await openWritingSession(ids), true)
  assert.match(opts.prompt, /^\/writing-desk-craft\n\n引用素材:/)
  assert.ok(opts.prompt.includes('《a》(a)'))
  assert.ok(opts.prompt.includes('《b》(b)'))
  assert.equal(getDesk().toast.error, false)
  assert.equal(getDesk().toast.retry, null)
  assert.match(getDesk().toast.text, /已请求.*确认输入框/)
  const other = dock('other')
  t.mock.timers.tick(30000)
  assert.deepEqual(old.calls, [])
  assert.deepEqual(other.calls, [])
  assert.deepEqual(links, [])
})

test('无 openSession 的旧会话降级不把待确认请求说成已新建', async () => {
  const prompts = []
  setSessionWorkspace({ startSession(_id, options) { prompts.push(options.prompt) } })
  assert.equal(await openExistingSession('previous', { workId: 'w' }), true)
  assert.match(getDesk().toast.text, /不支持回到旧对话.*已请求.*确认输入框/)
  assert.doesNotMatch(getDesk().toast.text, /已新建|放在了输入框|已插入/)
  assert.equal(getDesk().toast.retry, null)
  assert.equal(prompts.length, 1)
  assert.deepEqual(links, [])
})

test('审读与选段的纯文本请求同样只报告待确认，不补投富引用', async () => {
  const target = dock('new')
  const prompts = []
  setSessionWorkspace({ startSession(_id, options) { prompts.push(options.prompt) } })
  assert.equal(await openReviewSession('w', [{ row: { severity: 'P1', axis: 'intent' }, i: 0 }], 'previous'), true)
  assert.match(prompts[0], /^\/writing-desk-polish\n\n.*审读发现.*\(w\)/)
  assert.match(getDesk().toast.text, /已请求.*确认输入框/)
  assert.equal(getDesk().toast.retry, null)
  assert.equal(await openSelectionSession('w', '正文片段'), true)
  assert.match(prompts[1], /^\/writing-desk-polish\n\n\[选段\].*\(w\).*正文片段/)
  assert.match(getDesk().toast.text, /已请求.*确认输入框/)
  assert.equal(getDesk().toast.retry, null)
  assert.deepEqual([...target.calls, ...target.gesture, ...links], [])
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

test('平台稿的继续创作、选段与审读引用始终指向所选稿件并按该稿登记会话', async () => {
  setDesk({ state: { items: [], capsules: [], works: [{ ...work, variants: { zhihu: { current: { title: '知乎稿', article: '知乎正文' }, sessionIds: ['zhihu-old'] } } }] } })
  const quotes = [], gestures = [], opened = []
  setComposer({ sessionId: 'draft-chat', getDraft: () => '', captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: text => { gestures.push(text); return true }, insertQuote: (text, summary) => { quotes.push({ text, summary }); return true } })
  setSessionWorkspace({
    async openWorkspace(_id, before) { before('draft-chat') },
    async openSession(id) { opened.push(id) },
  }, () => 'ws')
  assert.equal(await openWritingSession({ workId: 'w', draftId: 'zhihu' }), true)
  assert.equal(await openSelectionSession('w', '知乎选段', 'zhihu'), true)
  assert.equal(await openReviewSession('w', [{ row: { severity: 'P1', axis: 'intent' }, i: 2 }], 'draft-chat', 'zhihu'), true)
  assert.deepEqual(quotes.map(row => row.summary.label), ['作品', '选段', '审读发现'])
  for (const quote of quotes) {
    assert.match(quote.text, /draftId=zhihu/)
    assert.match(quote.text, /知乎稿/)
    assert.doesNotMatch(quote.text, /draftId=general/)
  }
  assert.match(quotes[1].text, /知乎选段/)
  assert.match(quotes[2].text, /第3条/)
  assert.deepEqual(opened, ['draft-chat'])
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'draft-chat', draftId: 'zhihu' }])
  assert.equal(gestures.filter(text => text.includes('/writing-desk-craft')).length, 1)
  assert.equal(gestures.filter(text => text.includes('/writing-desk-polish')).length, 2)
})

test('审读发现签带条目定位与建议要点，选段签带修改手势，空标题引用退为未命名作品', async () => {
  setDesk({ state: { items: [], capsules: [], works: [{ ...work, current: { title: '作品名', article: '正文' } }] } })
  const quotes = [], gestures = []
  setComposer({ sessionId: 'chat', getDraft: () => '', captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: text => { gestures.push(text); return true }, insertQuote: (text, summary) => { quotes.push({ text, summary }); return true } })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('chat') } }, () => 'ws')
  assert.equal(await openSelectionSession('w', '选中片段'), true)
  assert.equal(await openReviewSession('w', [{ row: { severity: 'P1', axis: 'standards', location: '第2段', suggestion: '把结论提前' }, i: 1 }], 'chat'), true)
  assert.match(quotes[0].text, /选段/)
  assert.equal(gestures[0].trim(), '/writing-desk-polish')
  assert.match(quotes[1].text, /第2条/)
  assert.match(quotes[1].text, /第2段/)
  assert.match(quotes[1].text, /把结论提前/)
  assert.equal(gestures[1].trim(), '/writing-desk-polish')

  setDesk({ state: { items: [], capsules: [{ id: 'cap_1', name: '一张胶囊', itemIds: ['a', 'b'] }], works: [{ id: 'blank', current: { title: '', article: '正文' } }], items: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] } })
  assert.match(referenceText({ workId: 'blank' }), /未命名作品/)
  assert.match(referenceText({ capsuleIds: ['cap_1'] }), /\(cap_1\)/)
})

test('改写草稿同时引用目标稿与明确来源，不自动发送或替换会话输入', async () => {
  setDesk({ state: { items: [], capsules: [], works: [{ ...work, current: { title: '通用稿题名' }, variants: { zhihu: { current: { title: '知乎改写目标' } } } }] } })
  const quotes = [], gestures = []
  setComposer({ sessionId: 'rewrite-chat', getDraft: () => '已有未发送文字', captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    setDraft() { assert.fail('不能替换用户输入') }, send() { assert.fail('不能自动发送') },
    insertText: text => { gestures.push(text); return true }, insertQuote: (text, summary) => { quotes.push({ text, summary }); return true } })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('rewrite-chat') } }, () => 'ws')
  assert.equal(await openRewriteSession('w', 'zhihu', 'general'), true)
  assert.equal(gestures.length, 1)
  assert.match(gestures[0], /\/writing-desk-rewrite/)
  assert.equal(quotes.length, 2)
  assert.match(quotes[0].text, /知乎改写目标.*draftId=zhihu/)
  assert.match(quotes[1].text, /改写来源.*通用稿题名.*draftId=general/)
  assert.deepEqual(links, [{ op: 'link_work_session', id: 'w', sessionId: 'rewrite-chat', draftId: 'zhihu' }])
})

test('openProduceSession 每个 draftId 一条作品签与请求句，多目标逐条列出且不自动发送', async () => {
  setDesk({
    state: {
      items: [], capsules: [],
      styles: [
        { id: 'st_default', name: '默认文风', platforms: [] },
        { id: 'st_weixin', name: '深度叙事', platforms: ['weixin'] },
        { id: 'st_xhs', name: '图片笔记', platforms: ['xiaohongshu'] },
      ],
      activeStyleId: 'st_default',
      works: [{
        id: 'w', current: { title: '通用题名' },
        variants: { weixin: { current: { title: '公众号稿' } }, xiaohongshu: { current: { title: '小红书稿' } } },
      }],
    },
  })
  const quotes = [], gestures = [], sends = []
  setComposer({
    sessionId: 'produce-chat', getDraft: () => '已有未发送文字',
    setDraft() { assert.fail('不能替换用户输入') }, send() { sends.push('sent') },
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: text => { gestures.push(text); return true },
    insertQuote: (text, summary) => { quotes.push({ text, summary }); return true },
  })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('produce-chat') } }, () => 'ws')
  assert.equal(await openProduceSession('w', ['weixin', 'xiaohongshu']), true)
  assert.deepEqual(quotes.map(row => row.text.match(/draftId=([\w-]+)/)?.[1]), ['weixin', 'xiaohongshu'])
  assert.equal(quotes[0].summary.label, '作品')
  assert.equal(gestures[0].trim(), '/writing-desk-craft')
  assert.match(gestures[1], /请按以下目标成稿/)
  assert.match(gestures[1], /draftId=weixin/)
  assert.match(gestures[1], /draftId=xiaohongshu/)
  assert.match(gestures[1], /深度叙事/)
  assert.match(gestures[1], /图片笔记/)
  assert.deepEqual(links, [
    { op: 'link_work_session', id: 'w', sessionId: 'produce-chat', draftId: 'weixin' },
    { op: 'link_work_session', id: 'w', sessionId: 'produce-chat', draftId: 'xiaohongshu' },
  ])
  assert.deepEqual(sends, [])
})

test('openRewriteSession 多目标与意图类型生成逐条请求句，仍带目标签与来源签', async () => {
  setDesk({
    state: {
      items: [], capsules: [],
      styles: [
        { id: 'st_default', name: '默认文风', platforms: [] },
        { id: 'st_weixin', name: '深度叙事', platforms: ['weixin'] },
        { id: 'st_xhs', name: '图片笔记', platforms: ['xiaohongshu'] },
      ],
      activeStyleId: 'st_default',
      works: [{
        id: 'w', current: { title: '通用题名' },
        variants: { weixin: { current: { title: '公众号稿' } }, xiaohongshu: { current: { title: '小红书稿' } } },
      }],
    },
  })
  const quotes = [], gestures = []
  setComposer({
    sessionId: 'rewrite-chat', getDraft: () => '',
    setDraft() { assert.fail('不能替换用户输入') }, send() { assert.fail('不能自动发送') },
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: text => { gestures.push(text); return true },
    insertQuote: (text, summary) => { quotes.push({ text, summary }); return true },
  })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('rewrite-chat') } }, () => 'ws')
  assert.equal(await openRewriteSession('w', ['weixin', 'xiaohongshu'], 'general', { intent: 'platform' }), true)
  assert.equal(quotes.length, 3)
  assert.match(quotes[0].text, /公众号稿.*draftId=weixin/)
  assert.match(quotes[1].text, /小红书稿.*draftId=xiaohongshu/)
  assert.match(quotes[2].text, /改写来源.*通用题名.*draftId=general/)
  assert.match(gestures.at(-1), /请按以下目标改写/)
  assert.match(gestures.at(-1), /深度叙事/)
  assert.match(gestures.at(-1), /图片笔记/)
  assert.equal(links.length, 2)
})

for (const [intent, expected] of [['platform', /请按平台改写/], ['source', /来源「通用稿」已更新/], ['voice', /平台文风已改为《深度叙事》/]]) {
  test(`openRewriteSession 意图 ${intent} 预填对应请求句`, async () => {
    setDesk({
      state: {
        items: [], capsules: [],
        styles: [{ id: 'st_weixin', name: '深度叙事', platforms: ['weixin'] }],
        activeStyleId: 'st_weixin',
        works: [{ id: 'w', current: { title: '通用题名' }, variants: { zhihu: { current: { title: '知乎稿' } } } }],
      },
    })
    const gestures = []
    setComposer({
      sessionId: 'chat', getDraft: () => '',
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
      insertText: text => { gestures.push(text); return true },
      insertQuote: () => true,
    })
    setSessionWorkspace({ async openWorkspace(_id, before) { before('chat') } }, () => 'ws')
    assert.equal(await openRewriteSession('w', 'zhihu', 'general', { intent }), true)
    assert.match(gestures.at(-1), expected)
  })
}

test('openProduceSession 纯文本兜底也带作品签与请求句，不冒充已送达', async () => {
  setDesk({
    state: {
      items: [], capsules: [], styles: [{ id: 'st_weixin', name: '深度叙事', platforms: ['weixin'] }],
      activeStyleId: 'st_weixin',
      works: [{ id: 'w', current: { title: '通用题名' }, variants: { weixin: { current: { title: '公众号稿' } } } }],
    },
  })
  const prompts = []
  setSessionWorkspace({ startSession(_id, options) { prompts.push(options.prompt) } })
  assert.equal(await openProduceSession('w', 'weixin'), true)
  assert.match(prompts[0], /^\/writing-desk-craft\n\n/)
  assert.match(prompts[0], /draftId=weixin/)
  assert.match(prompts[0], /深度叙事/)
  assert.match(getDesk().toast.text, /已请求.*确认输入框/)
  assert.equal(getDesk().toast.retry, null)
})
