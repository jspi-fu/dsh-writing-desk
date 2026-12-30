import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildDemo } from '../src/demo.js'
import { withLang } from '../src/i18n.js'
import { applyOps } from '../src/ops.js'
import { buildSeed } from '../src/seed.js'
import { selectScheduleFocus } from '../src/schedule-focus.js'
import { reminderDue } from '../src/state.js'
import { Store } from '../src/store.js'
import { hasUnpublishedChange, workState } from '../src/work.js'

const NOW = new Date('2026-11-21T18:00:00+08:00')
const HOUR = 60 * 60 * 1000
const COLLECTIONS = ['items', 'capsules', 'works']
const SAMPLE_COLLECTIONS = [...COLLECTIONS, 'skills', 'styles']
const CJK = /[一-鿿]/
const clone = value => structuredClone(value)
const at = (base, hours) => new Date(base.getTime() + hours * HOUR).toISOString()
const demoRows = (state, key) => state[key].filter(row => row.demo)
const userRows = state => Object.fromEntries(COLLECTIONS.map(key => [key, state[key].filter(row => !row.sample)]))

function addOwnContent(state) {
  const first = applyOps(state, [{ op: 'add_item', title: '我的第一条内容', body: '不能被动到' }]).receipts[0].target
  const second = applyOps(state, [{ op: 'add_item', title: '我的第二条内容' }]).receipts[0].target
  const work = applyOps(state, [{ op: 'create_work', itemIds: [first] }]).receipts[0].target
  applyOps(state, [{ op: 'update_work', id: work, article: '我的正文', coverText: '我的封面字' }])
  applyOps(state, [{ op: 'add_capsule', name: '我的胶囊', itemIds: [first, second] }])
  return { itemIds: [first, second], workId: work }
}

test('buildSeed 首次每类仅一张示例卡、一个胶囊、三件作品与一条次日排期', () => {
  const state = buildSeed(NOW)
  const demo = buildDemo(NOW)

  assert.deepEqual(state.items.map(row => row.id), ['seed_1', 'seed_2', 'seed_3', 'seed_4', 'seed_5'])
  assert.deepEqual(state.items.map(row => row.kind), ['note', 'image', 'web', 'image', 'quote'])
  assert.equal(state.items.some(row => row.demo), false, '示例卡不再标记 demo')
  assert.equal(state.items.some(row => 'angleId' in row || 'personaIds' in row), false, '示例卡不挂角度与读者字段')
  assert.equal(state.items.filter(row => row.scheduledAt).length, 1, '只有一张卡有排期')
  assert.deepEqual(state.skills, [], '规则示例已移除')
  assert.equal('people' in state, false, '不再保留读者集合')
  assert.equal('angles' in state, false, '不再保留角度集合')
  assert.equal(state.styles.length, 6, '平台文风预设保留')
  assert.equal(state.styles.some(row => row.sample), false, '风格预设不是可清示例')

  assert.equal(state.capsules.length, 1)
  const capsule = state.capsules[0]
  assert.deepEqual(capsule.itemIds, ['seed_4', 'seed_5'])
  assert.equal(capsule.name, state.items.find(row => row.id === 'seed_4').title, '胶囊名取首位成员标题')
  assert.equal(capsule.sample, true)
  assert.equal(capsule.demo, undefined)

  assert.deepEqual(demoRows(state, 'works'), demo.works)
  assert.equal(demo.works.length, 3)
  assert.equal(state.sampleScheduleReset, true, '重开不会再跑旧示例排期清理迁移')
  assert.deepEqual(demo.works.map(workState).sort(), ['draft', 'published', 'published'])
  for (const work of demo.works.filter(row => workState(row) === 'published')) assert.ok(work.published, `${work.id} 有冻结稿`)
  for (const work of demo.works) {
    for (const field of ['title', 'coverText', 'article']) assert.ok(work.current[field].trim(), `${work.id}.${field}`)
    assert.ok(work.current.cover?.src.startsWith('/writing-desk/assets/'), `${work.id} 有现成封面`)
    assert.equal(work.sourceSnapshot.length, work.sourceItemIds.length)
    for (const entry of work.sourceSnapshot) {
      const item = demo.items.find(row => row.id === entry.itemId)
      assert.deepEqual(entry, { itemId: item.id, title: item.title, kind: item.kind })
    }
    for (const capsuleId of work.sourceCapsuleIds) assert.ok(demo.capsules.some(row => row.id === capsuleId))
  }
  const published = demo.works.find(row => row.id === 'demo_work_published')
  assert.equal(published.publication.publishedAt, published.published.publishedAt)
  assert.equal(published.published.rev, undefined)
  assert.equal(hasUnpublishedChange(published), false)

  const scheduled = state.items.find(row => row.scheduledAt)
  assert.equal(scheduled.id, 'seed_2')
  assert.equal(scheduled.scheduledAt, at(NOW, 26), '文件卡排到安装次日 20:00')
  assert.equal(scheduled.reminder, true)
  assert.equal(scheduled.remindedAt, null)
  assert.equal(reminderDue(scheduled, NOW), false)
  assert.equal(reminderDue(scheduled, new Date(scheduled.scheduledAt)), true)
  const focus = selectScheduleFocus(state.items, state.capsules, NOW)
  assert.equal(focus?.id, 'seed_2')
  assert.equal(focus?.scheduledAt, at(NOW, 26))
})

test('clear_samples 一次清掉示例卡、胶囊与作品，保留用户实体、来源快照与风格预设', () => {
  const state = buildSeed(NOW)
  const own = addOwnContent(state)
  const sampleWorkId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_3'] }]).receipts[0].target
  applyOps(state, [{ op: 'update_work', id: sampleWorkId, article: '用户基于示例写成的正文' }])
  const childId = applyOps(state, [{ op: 'add_item', title: '挂在示例下的自己的内容' }]).receipts[0].target
  state.items.find(row => row.id === childId).parentId = 'seed_1'
  const expected = clone(userRows(state))
  expected.items.find(row => row.id === childId).parentId = null
  const styleIds = state.styles.map(row => row.id)

  const { receipts, errors } = applyOps(state, [{ op: 'clear_samples' }])
  assert.deepEqual(errors, [])
  assert.match(receipts[0].text, /已清空全部示例数据/)
  assert.deepEqual(userRows(state), expected)
  for (const key of SAMPLE_COLLECTIONS) assert.equal(state[key].some(row => row.sample), false, `${key} 不残留 sample`)
  assert.ok(state.items.some(row => row.id === own.itemIds[0]))
  assert.ok(state.works.some(row => row.id === own.workId))
  assert.equal(state.works.find(row => row.id === sampleWorkId).sourceSnapshot[0].title, buildSeed(NOW).items.find(row => row.id === 'seed_3').title)
  assert.deepEqual(state.styles.map(row => row.id), styleIds, '风格预设不受清空影响')
  assert.equal(state.sampleCleared, true)

  const once = clone(state)
  const again = applyOps(state, [{ op: 'clear_samples' }])
  assert.deepEqual(again.errors, [])
  assert.deepEqual(state, once, '重复清空不改变用户内容')
})

test('clear_samples 保护混合用户胶囊：不足两名时整批拒绝，足够时只摘示例成员', () => {
  const state = buildSeed(NOW)
  const first = applyOps(state, [{ op: 'add_item', title: '我的成员一' }]).receipts[0].target
  const mixed = applyOps(state, [{ op: 'add_capsule', name: '我的混合胶囊', itemIds: [first, 'seed_1'] }]).receipts[0].target
  const before = clone(state)

  const blocked = applyOps(state, [{ op: 'clear_samples' }])
  assert.deepEqual(blocked.receipts, [])
  assert.equal(blocked.errors.length, 1)
  assert.match(blocked.errors[0], /我的混合胶囊/)
  assert.match(blocked.errors[0], /未改动任何数据/)
  assert.deepEqual(state, before)
  const english = withLang('en', () => applyOps(state, [{ op: 'clear_samples' }]))
  assert.match(english.errors[0], /your capsule "我的混合胶囊".*Nothing was changed/)
  assert.deepEqual(state, before)

  assert.deepEqual(applyOps(state, [{ op: 'delete_capsule', id: mixed }]).errors, [])
  const second = applyOps(state, [{ op: 'add_item', title: '我的成员二' }]).receipts[0].target
  const safe = applyOps(state, [{ op: 'add_capsule', name: '安全混合胶囊', itemIds: [first, second, 'seed_2'] }]).receipts[0].target
  const cleared = applyOps(state, [{ op: 'clear_samples' }])
  assert.deepEqual(cleared.errors, [])
  assert.deepEqual(state.capsules.find(row => row.id === safe)?.itemIds, [first, second])
  assert.ok(state.items.some(row => row.id === first) && state.items.some(row => row.id === second))
  for (const key of SAMPLE_COLLECTIONS) assert.equal(state[key].some(row => row.sample), false)
})

test('load_demo 与 clear_demo 独立入口已移除', () => {
  const state = buildSeed(NOW)
  const before = clone(state)
  for (const op of ['load_demo', 'clear_demo']) {
    const result = applyOps(state, [{ op }])
    assert.deepEqual(result.receipts, [])
    assert.equal(result.errors.length, 1)
    assert.match(result.errors[0], /不支持的操作/)
  }
  assert.deepEqual(state, before)
})

test('英文 buildSeed 自动带英文示例卡与英文胶囊名，统一清空回执完整', () => {
  const zh = buildSeed(NOW, 'zh')
  const en = buildSeed(NOW, 'en')
  for (const row of en.items) {
    assert.equal(row.sample, true)
    for (const value of [row.title, row.body, row.source, ...row.tags]) assert.ok(!CJK.test(value), `${row.id}: ${value}`)
  }
  assert.ok(!CJK.test(en.capsules[0].name), en.capsules[0].name)
  for (const work of demoRows(en, 'works')) {
    for (const field of ['title', 'coverText', 'article']) assert.ok(!CJK.test(work.current[field]), `${work.id}.${field}`)
  }
  assert.deepEqual(
    en.items.map(row => [row.id, row.scheduledAt, row.media?.src]),
    zh.items.map(row => [row.id, row.scheduledAt, row.media?.src]),
  )
  const cleared = withLang('en', () => applyOps(en, [{ op: 'clear_samples' }]))
  assert.match(cleared.receipts[0].text, /Cleared all sample data/)
  assert.deepEqual(cleared.errors, [])
})

test('Store 首次建库自动持久化精简示例，重开保留排期，统一清空可撤销', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-demo-'))
  try {
    const store = new Store(dir)
    const seeded = await store.read()
    assert.equal(seeded.items.length, 5)
    assert.equal(demoRows(seeded, 'works').length, 3)
    const future = seeded.items.find(row => row.id === 'seed_2').scheduledAt

    const reopened = await new Store(dir).read()
    assert.equal(reopened.sampleScheduleReset, true)
    assert.equal(reopened.items.find(row => row.id === 'seed_2').scheduledAt, future)
    assert.equal(reopened.capsules.length, 1)

    const own = await store.mutate('准备自己的内容', state => {
      const result = applyOps(state, [{ op: 'add_item', title: '我的持久内容' }])
      return result.receipts[0].target
    }, { undoable: false })
    await store.mutate('清空示例数据', state => applyOps(state, [{ op: 'clear_samples' }]))
    const cleared = await store.read()
    assert.equal(cleared.items.some(row => row.sample), false)
    assert.equal(cleared.works.length, 0)
    assert.ok(cleared.items.some(row => row.id === own))
    assert.equal(cleared.styles.length, 6)

    assert.equal(await store.undoLast(), '清空示例数据')
    const restored = await store.read()
    assert.equal(restored.items.length, 6, '撤销后 5 条示例 + 1 条自己的内容')
    assert.equal(demoRows(restored, 'works').length, 3)
    assert.ok(restored.items.some(row => row.id === own))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
