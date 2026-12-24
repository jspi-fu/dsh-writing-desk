import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getDesk, setDesk, uploadFile } from '../client/desk.js'

const file = name => new File([name], name, { type: 'text/plain' })
const response = (data, status = 200) => Response.json(data, { status })
const upload = name => ({ kind: 'file', src: `writing-desk/files/${name}` })
const receipt = id => ({ state: { items: [{ id }] }, receipts: [{ kind: 'item', target: id, text: id }], errors: [] })
const row = key => ({ key, name: `${key}.txt`, file: file(`${key}.txt`), title: `Title ${key}`, body: `Body ${key}` })

test('上传只把写入前明确拒绝标为可重试，不把缺回执的 200 当成功', async t => {
  const replies = [response({ error: 'size' }, 413), response({ error: 'type' }, 415), response({ error: 'unknown' }, 503), response({}), response({ src: 'something' }), response(upload('ok'))]
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(replies.shift()))
  for (let i = 0; i < 2; i++) await assert.rejects(uploadFile(file('test.txt')), err => err.retryable === true)
  for (let i = 0; i < 3; i++) await assert.rejects(uploadFile(file('test.txt')), err => !err.retryable)
  assert.deepEqual(await uploadFile(file('test.txt')), upload('ok'))
})

test('混合失败保持一条驻留反馈；连续重试只重做明确失败的阶段，保留最新输入', async t => {
  const { createTransferBatch, saveFileIdea, showTransferFailures } = await import('../client/transfer-batch.js')
  const uploads = {}, ops = {}, writes = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/upload')) {
      const name = init.body.name
      uploads[name] = (uploads[name] ?? 0) + 1
      if (name === 'unknown.txt') throw new TypeError('lost upload reply')
      if (name === 'reject.txt' && uploads[name] < 3) return response({ error: `blocked ${uploads[name]}` }, 415)
      return response(upload(name))
    }
    assert.match(url, /\/ops$/)
    const [op] = JSON.parse(init.body).ops
    const name = op.media.name
    ops[name] = (ops[name] ?? 0) + 1
    writes.push(op)
    if (name === 'edit.txt' && ops[name] === 1) return response({ state: {}, receipts: [], errors: ['rejected title'] })
    if (name === 'lost.txt') return response({})
    return response(receipt(name))
  })
  const batch = createTransferBatch()
  const rows = ['ok', 'reject', 'edit', 'unknown', 'lost'].map(row)
  let result
  batch.resume = async keys => {
    result = await batch.run(rows, (item, progress) => saveFileIdea(item, progress, ['tag']), keys)
    if (result.failures.length) showTransferFailures(batch, result.failures)
  }
  await batch.resume()
  assert.equal(result.failures.length, 4)
  assert.equal(getDesk().toast.error, true)
  assert.equal(getDesk().toast.details.length, 4)
  assert.ok(getDesk().toast.details.some(s => s.includes('lost.txt') && s.includes('核对')))
  rows[2].title = 'Corrected title'
  rows.push(row('new'))
  await getDesk().toast.retry()
  assert.deepEqual(result.failures.map(f => f.key), ['reject', 'unknown', 'lost'])
  assert.ok(getDesk().toast.details.some(s => s.includes('blocked 2')))
  assert.equal(writes.findLast(op => op.media.name === 'edit.txt').title, 'Corrected title')
  await getDesk().toast.retry()
  assert.equal(getDesk().toast.retry, null)
  assert.deepEqual(result.failures.map(f => f.key), ['unknown', 'lost'])
  assert.deepEqual(uploads, { 'ok.txt': 1, 'reject.txt': 3, 'edit.txt': 1, 'unknown.txt': 1, 'lost.txt': 1 })
  assert.deepEqual(ops, { 'ok.txt': 1, 'edit.txt': 2, 'lost.txt': 1, 'reject.txt': 1 })
  await batch.resume()
  assert.equal(uploads['new.txt'], 1)
  assert.equal(ops['lost.txt'], 1)
  assert.equal(uploads['unknown.txt'], 1)
  setDesk({ toast: null })
})

test('提炼只重新读取失败链接，删除一条不再传入会话，返回次序跟随当前表单', async t => {
  const { createTransferBatch, readStyleLink } = await import('../client/transfer-batch.js')
  const requested = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.match(url, /\/harvest-text$/)
    const { urls } = JSON.parse(init.body)
    assert.equal(urls.length, 1)
    requested.push(urls[0])
    const n = requested.filter(item => item === urls[0]).length
    return response(urls[0] !== 'a' && n === 1 ? { failures: [`${urls[0]}: unreadable`], text: '' } : { text: 'text ' + urls[0], failures: [] })
  })
  const links = ['a', 'b', 'c'].map(key => ({ key, name: key }))
  const batch = createTransferBatch()
  const first = await batch.run(links, readStyleLink)
  assert.equal(first.failures.length, 2)
  const second = await batch.run([links[2], links[0]], readStyleLink)
  assert.equal(second.failures.length, 0)
  assert.deepEqual(second.completed.map(item => item.value), ['text c', 'text a'])
  assert.deepEqual(requested, ['a', 'b', 'c', 'c'])
})

test('捕获表单只用对应收据更新状态；错目标、失败、删后仍在都保留原数据', async t => {
  const { writeCaptureItem } = await import('../client/desk.js')
  const original = { items: [{ id: 'a' }] }
  setDesk({ state: original })
  let reply
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(response(reply)))
  for (const [op, data] of [
    [{ op: 'add_item' }, { receipts: [], errors: [], state: original }],
    [{ op: 'update_item', id: 'a' }, receipt('b')],
    [{ op: 'update_item', id: 'a' }, { ...receipt('a'), errors: ['rejected'] }],
    [{ op: 'delete_item', id: 'a' }, { state: original, receipts: [{ text: 'removed' }], errors: [] }],
  ]) {
    reply = data
    await assert.rejects(writeCaptureItem(op, 'save'))
    assert.equal(getDesk().state, original)
  }
  reply = { state: { ...original, capsules: [{ id: 'c', itemIds: ['a'] }] }, receipts: [{ kind: 'capsule', target: 'c', text: 'updated' }], errors: [] }
  assert.equal((await writeCaptureItem({ op: 'update_item', id: 'a' }, 'edit')).target, 'c')
  reply = { state: { items: [] }, receipts: [{ text: 'deleted' }], errors: [] }
  assert.equal((await writeCaptureItem({ op: 'delete_item', id: 'a' }, 'delete')).text, 'deleted')
  assert.deepEqual(getDesk().state, reply.state)
})

test('收藏链接：回执必须和本次编号相符，不能拿错误回包替换状态或显示成功', async t => {
  const { captureUrl } = await import('../client/desk.js')
  const original = { items: [{ id: 'keep' }] }
  setDesk({ state: original })
  const replies = [{}, { ...receipt('a'), id: 'b' }, { ...receipt('a'), id: 'a' }]
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(response(replies.shift())))
  for (let i = 0; i < 2; i++) {
    assert.equal(await captureUrl('https://example.test'), null)
    assert.equal(getDesk().state, original)
    assert.equal(getDesk().toast.error, true)
    assert.equal(getDesk().toast.retry, null)
  }
  assert.equal(await captureUrl('https://example.test'), 'a')
  assert.equal(getDesk().toast.error, false)
})

test('重试完成只清除原反馈，不会清掉回调发出的成功回执', async () => {
  const { retryToast, toast } = await import('../client/desk.js')
  toast('old', { error: true, retry: async () => { toast('success'); return true } })
  const original = getDesk().toast
  await retryToast(original)
  assert.equal(getDesk().toast.text, 'success')
  await retryToast(original)
  assert.equal(getDesk().toast.text, 'success')
  toast('old', { error: true, retry: async () => true })
  await retryToast(getDesk().toast)
  assert.equal(getDesk().toast, null)
})
