import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openWorkDraft } from '../client/work-save.js'
import { deleteWork, getDesk, saveWorkFields, setDesk } from '../client/desk.js'
import { applyOps } from '../src/ops.js'
import { Store } from '../src/store.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

function desk(id) {
  let current = { article: '初稿', rev: 1 }
  const calls = []
  const write = (_, fields) => new Promise((resolve, reject) => {
    calls.push({ fields, offline: () => reject(new Error('offline')), reply() {
      if (fields.rev !== current.rev && !fields.force) return resolve({ ok: false, conflict: true, rev: current.rev })
      current = { article: fields.article, rev: current.rev + 1 }
      resolve({ ok: true, rev: current.rev })
    } })
  })
  return {
    calls,
    open: () => openWorkDraft(id, { article: current.article }, current.rev, write),
    remote: article => { current = { article, rev: current.rev + 1 } },
    get current() { return current },
  }
}

test('保存中继续写、切页并立即重开，只按确认过的版本写末稿', async () => {
  const host = desk('queued')
  const editor = host.open()
  editor.edit('article', '第一段')
  const first = editor.save()
  await tick()
  editor.edit('article', '末稿')
  const closing = editor.save()
  const reopened = host.open()
  assert.equal(reopened.getSnapshot().draft.article, '末稿')
  assert.equal(host.calls.length, 1)
  host.calls[0].reply()
  await tick()
  assert.deepEqual(host.calls.map(row => [row.fields.article, row.fields.rev]), [['第一段', 1], ['末稿', 2]])
  host.calls[1].reply()
  assert.equal((await first).fields.article, '末稿')
  const saved = await closing
  assert.equal(saved.fields.article, '末稿')
  assert.equal(saved.fields.rev, 3)
  assert.equal(reopened.getSnapshot().dirty, false)
  assert.equal((await reopened.save()).fields.rev, 3)
  assert.equal(host.calls.length, 2)
})

test('切走后离线，重开取回末稿，手动重试并只在宿主确认后清除', async () => {
  const host = desk('offline')
  const editor = host.open()
  editor.edit('article', '发送中')
  const leaving = editor.save()
  await tick()
  editor.edit('article', '离线末稿')
  host.calls[0].offline()
  assert.equal((await leaving).ok, false)
  const reopened = host.open()
  assert.equal(reopened.getSnapshot().draft.article, '离线末稿')
  assert.equal(reopened.getSnapshot().error, 'offline')
  assert.equal(host.calls.length, 1)
  assert.deepEqual(host.current, { article: '初稿', rev: 1 })
  const retry = reopened.save()
  await tick()
  assert.equal(reopened.getSnapshot().dirty, true)
  host.calls[1].reply()
  assert.equal((await retry).ok, true)
  assert.deepEqual(host.current, { article: '离线末稿', rev: 2 })
  assert.equal(reopened.getSnapshot().error, null)
  host.remote('更新后的稿子')
  assert.equal(host.open().getSnapshot().draft.article, '更新后的稿子')
})

test('切走后 409，不自动覆盖；再次冲突要重新确认，也能明确放弃末稿', async () => {
  const host = desk('conflict')
  const editor = host.open()
  editor.edit('article', '发送中')
  const leaving = editor.save()
  await tick()
  editor.edit('article', '本地末稿')
  host.remote('远端新版')
  host.calls[0].reply()
  assert.equal((await leaving).conflict, true)
  const reopened = host.open()
  assert.equal(reopened.getSnapshot().draft.article, '本地末稿')
  assert.equal(reopened.getSnapshot().conflict.rev, 2)
  assert.equal((await reopened.save()).ok, false)
  assert.equal(host.calls.length, 1)
  const keep = reopened.save({ overwrite: true })
  await tick()
  assert.deepEqual(host.calls[1].fields, { article: '本地末稿', rev: 2 })
  host.remote('确认之后的新版')
  host.calls[1].reply()
  assert.equal((await keep).conflict, true)
  assert.deepEqual(host.current, { article: '确认之后的新版', rev: 3 })
  assert.equal(reopened.getSnapshot().draft.article, '本地末稿')
  reopened.reset({ article: host.current.article }, host.current.rev)
  assert.equal((await reopened.save()).fields.article, '确认之后的新版')
  assert.equal(host.calls.length, 2)
  assert.equal(reopened.getSnapshot().conflict, null)
})

test('组合期间远端换了正文，组合结束后先要求确认，不静默覆盖', async () => {
  const host = desk('composition-conflict')
  const editor = host.open()
  host.remote('远端新版')
  editor.observe({ article: host.current.article }, host.current.rev)
  assert.equal(editor.getSnapshot().draft.article, '远端新版')
  assert.equal(editor.getSnapshot().conflict, null)
  editor.edit('article', '本地续写', { compositionBase: '初稿' })
  assert.equal(editor.getSnapshot().conflict.rev, 2)
  assert.equal(editor.getSnapshot().dirty, true)
  assert.equal((await editor.save()).ok, false)
  assert.equal(host.calls.length, 0)
  const overwrite = editor.save({ overwrite: true })
  await tick()
  assert.deepEqual(host.calls[0].fields, { article: '本地续写', rev: 2 })
  host.calls[0].reply()
  assert.equal((await overwrite).ok, true)
  assert.deepEqual(host.current, { article: '本地续写', rev: 3 })
})

test('组合期间远端只推进 revision 且正文未变，不误报冲突', async () => {
  const host = desk('composition-same')
  const editor = host.open()
  host.remote('初稿')
  editor.observe({ article: host.current.article }, host.current.rev)
  assert.equal((await editor.save()).ok, true)
  assert.equal(host.calls.length, 0)
  editor.edit('article', '本地续写', { compositionBase: '初稿' })
  assert.equal(editor.getSnapshot().conflict, null)
  const saving = editor.save()
  await tick()
  assert.deepEqual(host.calls[0].fields, { article: '本地续写', rev: 2 })
  host.calls[0].reply()
  assert.equal((await saving).ok, true)
})

test('组合前已有本地修改，组合元数据不会清掉已存在的冲突', async () => {
  const host = desk('composition-existing-dirty')
  const editor = host.open()
  editor.edit('article', '组合前末稿')
  host.remote('远端新版')
  editor.observe({ article: host.current.article }, host.current.rev)
  assert.equal(editor.getSnapshot().conflict.rev, 2)
  editor.edit('article', '组合后续写', { compositionBase: '初稿' })
  assert.equal(editor.getSnapshot().conflict.rev, 2)
  assert.equal((await editor.save()).ok, false)
  assert.equal(host.calls.length, 0)
})

function workApi(t, id) {
  const initial = { works: [id, 'other'].map(id => ({ id, current: { rev: 1, article: '初稿' } })) }
  setDesk({ state: initial, workId: id, canUndo: false, toast: null })
  const calls = []
  const server = structuredClone(initial)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const [op] = JSON.parse(options.body).ops
    const deferred = Promise.withResolvers()
    calls.push({ op, offline: () => deferred.reject(new Error('offline')), reply(data) {
      if (data === undefined) {
        const result = applyOps(server, [op])
        data = { ...result, state: server }
      }
      deferred.resolve(Response.json(data))
    } })
    return deferred.promise
  })
  return { initial, calls, open: () => openWorkDraft(id, { article: '初稿' }, 1, saveWorkFields) }
}

test('HTTP 200 的保存仍需本作品回执和有效的下一版镜像，坏结果不能丢稿或换镜像', async t => {
  const id = 'save-receipt'
  const { initial, calls, open } = workApi(t, id)
  const draft = open()
  draft.edit('article', '末稿')
  const next = { id, current: { article: '末稿', rev: 2 } }
  const good = { errors: [], conflicts: [], receipts: [{ kind: 'work', target: id, text: '已保存' }], state: { works: [next] } }
  for (const invalid of [
    {}, { ...good, receipts: [] }, { ...good, receipts: [{ kind: 'work', target: 'other', text: '已保存' }] },
    { ...good, errors: ['写入失败'] }, { ...good, state: { works: [{ ...next, id: 'other' }] } },
    ...[null, 1, 1.5, Number.MAX_SAFE_INTEGER + 1].map(rev => ({ ...good, state: { works: [{ id, current: { rev } }] } })),
  ]) {
    const saving = draft.save()
    await tick()
    assert.equal(calls.at(-1).op.rev, 1)
    calls.at(-1).reply(invalid)
    assert.equal((await saving).ok, false)
    assert.equal(getDesk().state, initial)
    assert.equal(open().getSnapshot().draft.article, '末稿')
    assert.equal(open().getSnapshot().dirty, true)
  }
  const saving = draft.save()
  await tick()
  calls.at(-1).reply()
  assert.deepEqual((await saving).fields, { article: '末稿', rev: 2 })
  assert.equal(getDesk().state.works[0].current.article, '末稿')
  assert.equal(draft.getSnapshot().dirty, false)
})

test('别处撤销使宿主版本更低时，保留末稿并要求显式解决 409', async t => {
  const id = 'undone-version'
  const { calls } = workApi(t, id)
  const draft = openWorkDraft(id, { article: '第 2 版' }, 2, saveWorkFields)
  draft.edit('article', '末稿')
  const saving = draft.save()
  await tick()
  calls[0].reply()
  assert.equal((await saving).conflict, true)
  assert.equal(draft.getSnapshot().draft.article, '末稿')
  assert.equal(getDesk().state.works[0].current.article, '初稿')
  const retry = draft.save({ overwrite: true })
  await tick()
  assert.equal(calls[1].op.rev, 1)
  calls[1].reply()
  assert.deepEqual((await retry).fields, { article: '末稿', rev: 2 })
})

test('删除离线、业务拒绝或确认不完整时保留本地稿、当前编辑器和撤销状态，成功才清掉', async t => {
  const id = 'delete-receipt'
  const { initial, calls, open } = workApi(t, id)
  open().edit('article', '末稿')
  const removed = { errors: [], conflicts: [], receipts: [{ kind: 'work', target: id, text: '删除成功' }], state: { works: [initial.works[1]] } }
  for (const invalid of ['offline', { ...removed, errors: ['删除失败'] }, { ...removed, receipts: [] },
    { ...removed, receipts: [{ ...removed.receipts[0], target: 'other' }] }, { ...removed, state: {} }, { ...removed, state: initial }]) {
    const deleting = deleteWork(id)
    await tick()
    if (invalid === 'offline') calls.at(-1).offline()
    else calls.at(-1).reply(invalid)
    assert.equal(await deleting, false)
    assert.equal(getDesk().state, initial)
    assert.equal(getDesk().workId, id)
    assert.equal(getDesk().canUndo, false)
    assert.equal(open().getSnapshot().draft.article, '末稿')
    assert.equal(open().getSnapshot().dirty, true)
  }
  const retry = deleteWork(id)
  await tick()
  calls.at(-1).reply()
  assert.equal(await retry, true)
  assert.equal(getDesk().workId, null)
  assert.equal(getDesk().state.works.some(work => work.id === id), false)
  assert.equal(getDesk().canUndo, true)
  assert.equal(open().getSnapshot().dirty, false)
})

test('删除等待已发出的保存；重复确认和卸载不发第二次写入，完成不关闭后来打开的作品', async t => {
  const id = 'delete-inflight'
  const { calls, open } = workApi(t, id)
  const draft = open()
  draft.edit('article', '发送中')
  const saving = draft.save()
  await tick()
  draft.edit('article', '待删的末稿')
  const deleting = deleteWork(id)
  const duplicate = deleteWork(id)
  const leaving = draft.save()
  await tick()
  assert.deepEqual(calls.map(call => call.op.op), ['update_work'])
  setDesk({ workId: 'other' })
  calls[0].reply()
  await tick()
  assert.deepEqual(calls.map(call => call.op.op), ['update_work', 'delete_work'])
  assert.equal(open().getSnapshot().draft.article, '待删的末稿')
  calls[1].reply()
  assert.deepEqual(await Promise.all([deleting, duplicate]), [true, true])
  await Promise.all([saving, leaving])
  assert.equal(open().getSnapshot().dirty, false)
  assert.equal(getDesk().workId, 'other')
  assert.deepEqual(getDesk().state.works.map(row => row.id), ['other'])
})

test('只切模板得到本作品回执，重开工作台保留正文和下一版模板', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wd-work-theme-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new Store(dir)
  const id = 'theme-only'
  await store.mutate('setup', state => { state.works.push({ id, current: { article: '正文不改', themeId: 'plain', rev: 1 } }) })
  const changeTheme = (themeId, rev) => store.mutate('theme', state => applyOps(state, [{ op: 'update_work', id, rev, themeId }]))
  const current = async () => (await new Store(dir).read()).works.find(row => row.id === id).current
  const result = await changeTheme('serif', 1)
  assert.equal(result.receipts[0]?.target, id)
   assert.deepEqual(await current(), { article: '正文不改', themeId: 'serif', rev: 2, contentRev: 1 })
  await changeTheme('a'.repeat(41), 2)
  assert.equal((await current()).themeId, 'a'.repeat(40))
})
