import assert from 'node:assert/strict'
import fs, { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { apply as registerTools } from '../src/preset-tool.js'
import { ledgerPath, skillPath, stylePath } from '../src/skill-paths.js'
import { Store } from '../src/store.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'wd-recovery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { dir, store: new Store(dir) }
}

const FIXED = new Date('2025-01-02T03:04:06Z')
async function replaceAtSameTime(file, before, after) {
  const raw = await readFile(file, 'utf8')
  assert.ok(raw.includes(before))
  const next = raw.replace(before, after)
  assert.equal(Buffer.byteLength(next), Buffer.byteLength(raw))
  await writeFile(file, next)
  await utimes(file, FIXED, FIXED)
  assert.equal((await stat(file)).mtimeMs, FIXED.getTime())
}

const externalChanges = [
  ['state', dir => join(dir, 'state.json'), 'old item', 'new item', state => state.items.find(i => i.id === 'it_27').title],
  ['skill', skillPath, 'old rule', 'new rule', state => state.skills.find(s => s.name === 'Rule 27').rule],
  ['style', dir => stylePath(dir, 'st_27'), 'old tone', 'new tone', state => state.styles.find(s => s.id === 'st_27').tone],
  ['ledger', ledgerPath, 'old cite', 'new cite', state => state.skills.find(s => s.name === 'Rule 27').evidence],
]
for (const [kind, path, before, after, field] of externalChanges) {
  test(`#27: an independent ${kind} edit with identical size and mtime survives another write`, async t => {
    const { dir, store } = await fixture(t)
    await store.mutate('setup', draft => {
      draft.items.push({ id: 'it_27', title: 'old item' })
      draft.styles.push({ id: 'st_27', name: 'Style 27', tone: 'old tone' })
      draft.skills.push({ id: 'sk_27', name: 'Rule 27', rule: 'old rule', evidence: 'old cite', status: 'active' })
    })
    const file = path(dir)
    await utimes(file, FIXED, FIXED)
    const cached = new Store(dir)
    assert.equal(field(await cached.read()), before)
    await replaceAtSameTime(file, before, after)
    const observed = field(await cached.read())
    await cached.mutate('unrelated', draft => { draft.items[0].tags = ['unrelated'] })
    assert.deepEqual([observed, field(await new Store(dir).read())], [after, after])
  })
}

test('#27: a competing writer during an async mutation is preserved, and the rejected edit cannot leak', async t => {
  const { dir, store } = await fixture(t)
  await store.mutate('setup', draft => { draft.items[0].title = 'old item' })
  const file = join(dir, 'state.json')
  await utimes(file, FIXED, FIXED)
  const cached = new Store(dir)
  const before = await cached.read()
  await assert.rejects(cached.mutate('concurrent', async draft => {
    draft.items[1].title = 'not committed'
    await replaceAtSameTime(file, 'old item', 'new item')
  }), err => err.status === 409 && /重新|刷新|重试/.test(err.message))
  assert.equal(cached.undo.length, 0)
  const result = await cached.read()
  assert.equal(result.items[0].title, 'new item')
  assert.notEqual(result.items[1].title, 'not committed')
  assert.equal(result.items[1].id, before.items[1].id)
})

test('#27: two stores committing the same baseline cannot both report success', async t => {
  const { dir, store } = await fixture(t)
  await store.read()
  const stores = [store, new Store(dir)]
  let release
  const gate = new Promise(resolve => { release = resolve })
  let ready = 0
  const results = await Promise.allSettled(stores.map((host, index) => host.mutate('competing write', async draft => {
    draft.items[0].title = `Writer ${index}`
    if (++ready === stores.length) release()
    await gate
    return draft.items[0].title
  })))
  const saved = results.filter(result => result.status === 'fulfilled')
  const rejected = results.filter(result => result.status === 'rejected')
  assert.equal(saved.length, 1)
  assert.equal(rejected[0]?.reason.status, 409)
  assert.equal((await new Store(dir).read()).items[0].title, saved[0].value)
})

test('#27: an unreadable refresh never installs partial state or allows a mutation', async t => {
  const { dir, store } = await fixture(t)
  const cached = await store.read()
  const disk = await readFile(skillPath(dir))
  // Invalid UTF-8 cannot be rewritten as replacement characters.
  await writeFile(skillPath(dir), Buffer.from([0xff]))
  let ran = false
  await assert.rejects(store.read(), { code: 'ERR_ENCODING_INVALID_ENCODED_DATA' })
  await assert.rejects(store.mutate('must not run', () => { ran = true }), { code: 'ERR_ENCODING_INVALID_ENCODED_DATA' })
  assert.equal(ran, false)
  assert.strictEqual(store.state, cached)
  assert.deepEqual(await readFile(skillPath(dir)), Buffer.from([0xff]))
  await writeFile(skillPath(dir), disk)
  assert.deepEqual(await store.read(), cached)
})

test('#27: failed lock cleanup cannot turn a committed write into a failed receipt', async t => {
  const { dir, store } = await fixture(t)
  const lock = join(dir, 'state.json.lock')
  const priorTitle = (await store.read()).items[0].title
  // Inject an unlink failure in this isolated test process (Windows and POSIX).
  const unlink = fs.rm
  const fail = t.mock.method(fs, 'rm', (path, ...args) => path === lock
    ? Promise.reject(Object.assign(new Error('sharing violation'), { code: 'EBUSY' })) : unlink(path, ...args))
  syncBuiltinESMExports()
  try {
    const warning = t.mock.method(process, 'emitWarning', () => {})
    const receipt = await store.mutate('saved edit', draft => { draft.items[0].title = 'saved once'; return 'saved' })
    assert.equal(receipt, 'saved')
    assert.ok(warning.mock.calls.some(call => String(call.arguments[0]).includes(lock)))
  } finally {
    fail.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal((await new Store(dir).read()).items[0].title, 'saved once')
  // Even an old lock may be live. No timed stealing, and the undo entry survives.
  await utimes(lock, FIXED, FIXED)
  await assert.rejects(store.undoLast(), err => err.status === 409 && err.message.includes(lock))
  await rm(lock)
  assert.equal(await store.undoLast(), 'saved edit')
  assert.equal((await new Store(dir).read()).items[0].title, priorTitle)
})

const V1 = {
  version: 1, updatedAt: '2024-11-12T00:00:00.000Z',
  cards: [{ id: 'card-1', title: 'My card', content: 'My source', tags: ['mine'] }],
  works: [{ id: 'work-1', title: 'My draft', body: 'Line one\nLine two', sourceCardIds: ['card-1'] }],
  boxes: [], copies: [], drafts: [], mergeRecords: [], upgradeIntents: [], undoHistory: [], actions: [], templates: [],
}

test('#28: populated v1 is backed up byte for byte, migrated without samples and editable after restart', async t => {
  const { dir, store } = await fixture(t)
  const file = join(dir, 'state.json')
  const original = JSON.stringify(V1, null, 2) + '\n'
  await writeFile(file, original)
  const check = state => {
    assert.deepEqual(state.items.map(i => i.id), ['card-1'])
    assert.equal(state.items[0].body, 'My source')
    assert.deepEqual(state.items[0].tags, ['mine'])
    assert.deepEqual(state.works.map(w => w.id), ['work-1'])
    assert.deepEqual(state.works[0].sourceItemIds, ['card-1'])
    assert.equal(state.works[0].current.article, 'Line one\nLine two')
    assert.equal(state.works[0].current.title, 'My draft')
  }
  check(await store.read())
  const backups = () => readdir(dir).then(names => names.filter(name => name.endsWith('.bak')))
  const [backup] = await backups()
  assert.ok(backup, 'original must already have a backup before editing')
  assert.equal(await readFile(join(dir, backup), 'utf8'), original)
  await store.mutate('edit', state => { state.items[0].title = 'My edited card' })
  const restarted = await new Store(dir).read()
  check(restarted)
  assert.equal(restarted.items[0].title, 'My edited card')
  assert.deepEqual(await backups(), [backup])
  assert.equal(await readFile(join(dir, backup), 'utf8'), original)
})

for (const [name, input] of [
  ['unrecognized collection', { ...V1, drafts: [{ id: 'draft-1', data: 'unknown document' }] }],
  ['unknown record body', { ...V1, works: [{ id: 'work-2', payload: { lines: ['private'] } }] }],
  ['unknown format', { version: 42, data: { title: 'private' } }],
]) {
  test(`#28: ${name} refuses read and write on both starts, leaving original intact`, async t => {
    const { dir, store } = await fixture(t)
    const file = join(dir, 'state.json')
    const raw = JSON.stringify(input, null, 2) + '\n'
    await writeFile(file, raw)
    let ran = false
    for (const host of [store, new Store(dir)]) {
      await assert.rejects(host.read(), /迁移|备份|恢复/)
      await assert.rejects(host.mutate('must not run', () => { ran = true }), /迁移|备份|恢复/)
      assert.equal(await readFile(file, 'utf8'), raw)
      await assert.rejects(readFile(skillPath(dir)), { code: 'ENOENT' })
    }
    assert.equal(ran, false)
  })
}

function toolsFor(store) {
  const tools = new Map()
  registerTools({ get: key => key === 'writingDesk' ? { store } : undefined, tools: { register: tool => tools.set(tool.name, tool) } })
  return { read: tools.get('writing_desk_read'), write: tools.get('writing_desk_write') }
}

test('#29: ordinary writes require a valid read baseline; only explicit force bypasses conflicts', async t => {
  const { store } = await fixture(t)
  const { read, write } = toolsFor(store)
  const { receipts } = await store.mutate('create', draft => applyOps(draft, [{ op: 'create_work', itemIds: ['seed_1'] }]))
  const workId = receipts[0].target
  const get = async () => (await read.execute({ workIds: [workId] })).works[0]
  const initial = await get()
  assert.equal(initial.rev, 0)
  await assert.rejects(write.execute({ workId, intent: { purpose: 'first' } }), /writing_desk_read/)
  const first = await write.execute({ workId, rev: initial.rev, article: 'AI draft' })
  assert.equal(first.rev, 1)
  await store.mutate('human edit', draft => applyOps(draft, [{ op: 'update_work', id: workId, rev: first.rev, article: 'Human edit' }]))
  for (const rev of [undefined, null, '2', -1, 1.5]) {
    await assert.rejects(write.execute({ workId, rev, article: 'Do not overwrite' }), /writing_desk_read/)
  }
  await assert.rejects(write.execute({ workId, rev: first.rev, article: 'Stale' }), err =>
    err.status === 409 && err.rev === 2 && /writing_desk_read/.test(err.message))
  const protectedDraft = await get()
  assert.equal(protectedDraft.rev, 2)
  assert.equal(protectedDraft.existingDraft.text, 'Human edit')
  const fresh = await write.execute({ workId, rev: protectedDraft.rev, review: { findings: [] } })
  assert.equal(fresh.rev, 3)
  const forced = await write.execute({ workId, force: true, article: 'Authorized replacement' })
  assert.equal(forced.rev, 4)
  assert.equal((await get()).existingDraft.text, 'Authorized replacement')
})
