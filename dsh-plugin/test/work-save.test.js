import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteWorkDraft, openWorkDraft } from '../client/work-save.js'
import { getDesk, saveWorkFields, setDesk } from '../client/desk.js'
import { applyOps } from '../src/ops.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

test('同作品的通用稿与平台稿各自保存、冲突和重开，互不串字段或 revision', async () => {
  const pending = []
  const write = (id, fields) => {
    const request = Promise.withResolvers()
    pending.push({ id, fields, ...request })
    return request.promise
  }
  const general = openWorkDraft('isolated-work', { article: '通用原稿' }, 2, write, { draftId: 'general', contentRev: 1 })
  const zhihu = openWorkDraft('isolated-work', { article: '知乎原稿' }, 5, write, { draftId: 'zhihu', contentRev: 3 })
  general.edit('article', '通用末稿')
  zhihu.edit('article', '知乎末稿')
  const saves = [general.save(), zhihu.save()]
  await tick()
  assert.deepEqual(pending.map(row => row.fields), [
    { article: '通用末稿', rev: 2, draftId: 'general' }, { article: '知乎末稿', rev: 5, draftId: 'zhihu' },
  ])
  pending[0].resolve({ ok: true, rev: 3, contentRev: 2 })
  pending[1].resolve({ ok: false, conflict: true, rev: 6 })
  const [saved, conflict] = await Promise.all(saves)
  assert.deepEqual(saved.fields, { article: '通用末稿', rev: 3, draftId: 'general', contentRev: 2 })
  assert.equal(conflict.conflict, true)
  assert.equal(general.getSnapshot().conflict, null)
  assert.equal(general.getSnapshot().dirty, false)
  const reopened = openWorkDraft('isolated-work', { article: '知乎远端' }, 6, write, { draftId: 'zhihu', contentRev: 4 })
  assert.equal(reopened.getSnapshot().draft.article, '知乎末稿')
  assert.equal(reopened.getSnapshot().conflict.rev, 6)
  general.observe({ article: '通用远端' }, 4, 3)
  assert.equal(general.getSnapshot().draft.article, '通用远端')
  assert.equal(zhihu.getSnapshot().draft.article, '知乎末稿')
  reopened.reset({ article: '知乎远端' }, 6, 4)
  assert.deepEqual((await reopened.save()).fields, { article: '知乎远端', rev: 6, draftId: 'zhihu', contentRev: 4 })
  assert.equal(general.getSnapshot().rev, 4)
})

test('删除一份平台稿只等待和清除该稿，另一稿的未保存文本仍可恢复', async () => {
  const pending = Promise.withResolvers()
  const general = openWorkDraft('delete-one-variant', { article: '通用原稿' }, 1, () => assert.fail('通用稿不应自动保存'), { draftId: 'general' })
  const zhihu = openWorkDraft('delete-one-variant', { article: '知乎原稿' }, 1, () => pending.promise, { draftId: 'zhihu' })
  general.edit('article', '通用未保存')
  zhihu.edit('article', '知乎发送中')
  const saving = zhihu.save()
  await tick()
  let removed = false
  const deleting = deleteWorkDraft('delete-one-variant', () => { removed = true; return true }, 'zhihu')
  await tick()
  assert.equal(removed, false)
  const duplicateSave = zhihu.save()
  await tick()
  assert.equal(removed, false)
  pending.resolve({ ok: true, rev: 2, contentRev: 1 })
  await saving
  assert.equal((await duplicateSave).ok, false)
  assert.equal(await deleting, true)
  assert.equal(zhihu.getSnapshot().dirty, false)
  assert.equal(general.getSnapshot().dirty, true)
  assert.equal(openWorkDraft('delete-one-variant', {}, 1, () => assert.fail(), { draftId: 'general' }).getSnapshot().draft.article, '通用未保存')
  general.reset()
})

test('HTTP 保存按指定稿件核验下一 revision 和冲突镜像，不借用通用稿的 revision', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = { works: [{ id: 'draft-http', current: { article: '通用', rev: 7, contentRev: 2 }, variants: { zhihu: { current: { article: '知乎', rev: 0, contentRev: 0 } } } }] }
  setDesk({ state: structuredClone(state), toast: null })
  const operations = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const [op] = JSON.parse(options.body).ops
    operations.push(op)
    const result = applyOps(state, [op])
    return Response.json({ ...result, state: structuredClone(state) })
  })
  assert.deepEqual(await saveWorkFields('draft-http', { draftId: 'zhihu', article: '知乎末稿', rev: 0 }), { ok: true, rev: 1, contentRev: 1 })
  assert.equal(getDesk().state.works[0].current.rev, 7)
  const conflict = await saveWorkFields('draft-http', { draftId: 'zhihu', article: '过期末稿', rev: 0 })
  assert.equal(conflict.conflict, true)
  assert.equal(conflict.rev, 1)
  assert.equal(getDesk().state.works[0].variants.zhihu.current.article, '知乎末稿')
  assert.deepEqual(operations.map(op => [op.draftId, op.rev]), [['zhihu', 0], ['zhihu', 0]])
  assert.deepEqual(await saveWorkFields('draft-http', { article: '旧调用通用末稿', rev: 7 }), { ok: true, rev: 8, contentRev: 3 })
  assert.equal(getDesk().state.works[0].current.article, '旧调用通用末稿')
  assert.equal(getDesk().state.works[0].variants.zhihu.current.article, '知乎末稿')
  assert.equal(operations.at(-1).draftId, undefined)
})
