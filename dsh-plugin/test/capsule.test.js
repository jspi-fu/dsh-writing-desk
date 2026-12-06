import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { buildSeed, migrateState } from '../src/seed.js'
import { Store } from '../src/store.js'
import { entryTagShelf, tagShelf } from '../client/tags.js'

const NOW = new Date('2026-10-31T15:00:00+08:00')

function seed() {
  const state = buildSeed(NOW)
  // 测试沿用「裸示例」语义：去掉演示作品，也把首装自带排期的示例卡与示例胶囊还原成普通灵感。
  state.items = state.items.filter(row => !row.demo)
  for (const row of state.items) {
    if (!row.sample) continue
    row.status = 'idea'
    row.scheduledAt = null
    delete row.reminder
    delete row.remindedAt
  }
  state.capsules = state.capsules.filter(row => !row.demo && !row.sample)
  state.works = state.works.filter(row => !row.demo)
  return state
}

test('拖到一起生成命名胶囊并持久化,成员灵感保持独立', async () => {
  const state = seed()
  const { receipts, errors } = applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }])
  assert.deepEqual(errors, [])
  const capsule = state.capsules[0]
  assert.equal(capsule.name, '周末选题')
  assert.deepEqual(capsule.itemIds, ['seed_1', 'seed_2'])
  assert.equal(capsule.id, receipts[0].target)
  assert.ok(capsule.createdAt, '胶囊记下创建时间')
  assert.ok(state.items.some(i => i.id === 'seed_1'))
  assert.ok(state.items.some(i => i.id === 'seed_2'))
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-capsule-'))
  try {
    const saved = new Store(dir)
    await saved.mutate('聚合胶囊', s => applyOps(s, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }]))
    const reopened = new Store(dir)
    assert.deepEqual((await reopened.read()).capsules.map(c => c.name), ['周末选题', '老城立面：被时间改写的设计系统'], '自建胶囊与首装示例胶囊一起落盘')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('胶囊成员必须真实存在、去重、非空;空名字给默认名', () => {
  const state = seed()
  const missing = applyOps(state, [{ op: 'add_capsule', name: 'x', itemIds: ['nope', 'seed_1'] }])
  assert.equal(missing.errors.length, 1)
  assert.deepEqual(state.capsules, [], '拒收时不留下半个胶囊')
  const empty = applyOps(state, [{ op: 'add_capsule', itemIds: [] }])
  assert.equal(empty.errors.length, 1)
  const { receipts, errors: dupErrors } = applyOps(state, [{ op: 'add_capsule', itemIds: ['seed_1', 'seed_1', 'seed_2'] }])
  assert.deepEqual(dupErrors, [])
  const capsule = state.capsules.find(c => c.id === receipts[0].target)
  assert.deepEqual(capsule.itemIds, ['seed_1', 'seed_2'])
  assert.ok(capsule.name.startsWith('发布前 10 分钟检查清单'), '没起名就拿第一条成员的标题当名字')
  assert.ok(capsule.name.length <= 19, '名字按 18 字截断,够写在胶囊下面')
})

test('第一条成员既没有标题也没有正文时,胶囊退回默认名', () => {
  const state = seed()
  state.items.push({ id: 'bare', kind: 'note', title: '', body: '', tags: [], createdAt: NOW.toISOString() })
  const { receipts } = applyOps(state, [{ op: 'add_capsule', itemIds: ['bare', 'seed_2'] }])
  const capsule = state.capsules.find(c => c.id === receipts[0].target)
  assert.equal(capsule.name, '新胶囊')
})

test('改名与换成员;解散胶囊只删集合关系,成员灵感完整保留', () => {
  const state = seed()
  const { receipts } = applyOps(state, [{ op: 'add_capsule', name: '临时堆', itemIds: ['seed_1', 'seed_2'] }])
  const id = receipts[0].target
  const { receipts: renamed, errors: renameErrors } = applyOps(state, [{ op: 'update_capsule', id, name: '周末选题', itemIds: ['seed_2', 'seed_3'] }])
  assert.deepEqual(renameErrors, [])
  assert.equal(state.capsules[0].name, '周末选题')
  assert.deepEqual(state.capsules[0].itemIds, ['seed_2', 'seed_3'])
  const member = state.items.find(i => i.id === 'seed_3')
  const { receipts: dissolved, errors } = applyOps(state, [{ op: 'delete_capsule', id }])
  assert.deepEqual(errors, [])
  assert.deepEqual(state.capsules, [], '胶囊整个消失')
  assert.equal(state.items.find(i => i.id === 'seed_3')?.title, member.title)
  assert.equal(state.items.find(i => i.id === 'seed_3')?.status, member.status)
  assert.ok(dissolved[0].text.includes('周末选题'))
  assert.equal(applyOps(state, [{ op: 'delete_capsule', id }]).errors.length, 1)
  assert.equal(applyOps(state, [{ op: 'update_capsule', id, name: '再改' }]).errors.length, 1)
})

test('删掉成员灵感,只剩一个就自动解散', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '堆', itemIds: ['seed_1', 'seed_2', 'seed_3'] }])
  applyOps(state, [{ op: 'delete_item', id: 'seed_1' }])
  assert.deepEqual(state.capsules[0].itemIds, ['seed_2', 'seed_3'], '还剩两个成员时胶囊保留')
  applyOps(state, [{ op: 'delete_item', id: 'seed_2' }])
  assert.deepEqual(state.capsules, [], '只剩一个成员时胶囊自动解散')
  assert.ok(state.items.some(i => i.id === 'seed_3'), '最后一个成员仍独立存在')
})

test('清空示例遇到只剩一名用户成员的混合胶囊时整批拒绝', () => {
  const state = seed()
  const { receipts: added } = applyOps(state, [{ op: 'add_item', title: '我自己的' }])
  const mine = added[0].target
  applyOps(state, [
    { op: 'add_capsule', name: '混着', itemIds: ['seed_1', mine] },
    { op: 'add_capsule', name: '全是示例', itemIds: ['seed_2', 'seed_3'] },
  ])
  const before = structuredClone(state)
  const { errors } = applyOps(state, [{ op: 'clear_samples' }])
  assert.equal(errors.length, 1)
  assert.match(errors[0], /未改动任何数据/)
  assert.deepEqual(state, before, '不解散用户胶囊，也不留下清了一半的状态')
  assert.ok(state.items.some(i => i.id === mine), '自己的灵感仍在画布上')
})

test('一个灵感只属于一个胶囊;少于两个成员不能建胶囊', () => {
  const state = seed()
  assert.equal(applyOps(state, [{ op: 'add_capsule', name: '独苗', itemIds: ['seed_1'] }]).errors.length, 1, '单个成员不能建胶囊')
  applyOps(state, [{ op: 'add_capsule', name: '甲', itemIds: ['seed_1', 'seed_2'] }])
  applyOps(state, [{ op: 'add_capsule', name: '乙', itemIds: ['seed_2', 'seed_3'] }])
  assert.equal(state.capsules.length, 1, '甲被拿走 seed_2 后只剩一个成员,自动解散')
  assert.equal(state.capsules[0].name, '乙')
  assert.deepEqual(state.capsules[0].itemIds, ['seed_2', 'seed_3'])
})

test('拖走成员只剩一个时,update_capsule 自动解散,最后一个成员留在灵感流里', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '堆', itemIds: ['seed_1', 'seed_2'] }])
  const { receipts, errors } = applyOps(state, [{ op: 'update_capsule', id: state.capsules[0].id, itemIds: ['seed_1'] }])
  assert.deepEqual(errors, [])
  assert.equal(state.capsules.length, 0)
  assert.match(receipts[0].text, /自动解散/)
  const left = state.items.find(i => i.id === 'seed_1')
  assert.ok(left, '最后一个成员仍是独立灵感')
  assert.equal(left.pos, undefined, '解散不再写画布坐标')
})

test('读旧数据时,只剩一个成员的胶囊直接解散,成员留在灵感墙上', () => {
  const state = seed()
  state.capsules = [
    { id: 'cap_old', name: '旧胶囊', itemIds: ['seed_1'], createdAt: NOW.toISOString() },
    { id: 'cap_dup', name: '抢了别人成员的胶囊', itemIds: ['seed_2', 'seed_3'], createdAt: NOW.toISOString() },
    { id: 'cap_ok', name: '正常胶囊', itemIds: ['seed_2', 'seed_3'], createdAt: NOW.toISOString() },
  ]
  const migrated = migrateState(state)
  assert.deepEqual(migrated.capsules.map(c => c.id), ['cap_dup'], '单成员胶囊解散,重复归属只留第一个')
  assert.deepEqual(migrated.capsules[0].itemIds, ['seed_2', 'seed_3'])
  assert.ok(migrated.items.some(i => i.id === 'seed_1'), '成员灵感仍在')
})

test('update_item 改标签同样前进版本,改别的字段不动版本', () => {
  const state = seed()
  applyOps(state, [{ op: 'update_item', id: 'seed_1', tags: ['手动放的'] }])
  const item = state.items.find(i => i.id === 'seed_1')
  assert.deepEqual(item.tags, ['手动放的'])
  assert.equal(item.revision, 1, '手动分类也是一次标签变更')
  applyOps(state, [{ op: 'update_item', id: 'seed_1', title: '换个标题' }])
  assert.equal(state.items.find(i => i.id === 'seed_1').revision, 1, '不动标签就不前进')
})

test('tagShelf:标签按使用次数排,同名去重', () => {
  const items = [
    { tags: ['选题', '周末'] },
    { tags: ['选题'] },
    { tags: ['周末', '素材'] },
    { tags: [] },
  ]
  assert.deepEqual(tagShelf(items), [
    { tag: '周末', count: 2 },
    { tag: '选题', count: 2 },
    { tag: '素材', count: 1 },
  ])
})

test('entryTagShelf:墙面条目口径,胶囊成员标签合并后只算一张卡', () => {
  const entries = [
    { type: 'item', item: { tags: ['选题', '周末'] } },
    { type: 'capsule', members: [{ tags: ['选题', '周末'] }, { tags: ['选题', '素材'] }] },
  ]
  assert.deepEqual(entryTagShelf(entries), [
    { tag: '周末', count: 2 },
    { tag: '选题', count: 2 },
    { tag: '素材', count: 1 },
  ])
})

test('收下的灵感直接落进胶囊:成为成员,回执报胶囊名', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }])
  const capsule = state.capsules[0]
  const { receipts, errors } = applyOps(state, [{ op: 'add_item', kind: 'note', title: '粘贴进来的截图', capsuleId: capsule.id }])
  assert.deepEqual(errors, [])
  const itemId = receipts[0].target
  assert.ok(state.items.some(row => row.id === itemId), '灵感照样落库')
  assert.deepEqual(capsule.itemIds, ['seed_1', 'seed_2', itemId], '追加在成员表末尾')
  assert.match(receipts[0].text, /收进胶囊/)
})

test('收下时胶囊已经不在了:就当普通灵感收下,不报错', () => {
  const state = seed()
  const { receipts, errors } = applyOps(state, [{ op: 'add_item', kind: 'note', title: '落空的收下', capsuleId: 'cap_gone' }])
  assert.deepEqual(errors, [])
  assert.equal(state.capsules.length, 0)
  assert.match(receipts[0].text, /记下灵感/)
})

test('胶囊排期按整体走:排一张成员,整张胶囊一起排到那一天', () => {
  const state = seed()
  const capsule = applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }]).receipts.length ? state.capsules[0] : null
  const when = '2026-11-05T09:00:00.000Z'
  const { receipts, errors } = applyOps(state, [{ op: 'schedule_item', id: 'seed_1', scheduledAt: when }])
  assert.deepEqual(errors, [])
  const members = state.items.filter(row => capsule.itemIds.includes(row.id))
  assert.equal(members.length, 2)
  for (const member of members) {
    assert.equal(member.scheduledAt, when, '两张成员排在同一天')
    assert.equal(member.status, 'outline', '排期后自愈成大纲')
  }
  assert.match(receipts[0].text, /胶囊《周末选题》/, '回执报胶囊名,不报成员名')
  assert.equal(receipts[0].kind, 'capsule')
})

test('胶囊手动改状态与取消排期同样按整体走', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }])
  const capsule = state.capsules[0]
  const members = () => state.items.filter(row => capsule.itemIds.includes(row.id))
  const { receipts } = applyOps(state, [{ op: 'update_item', id: 'seed_2', status: 'draft' }])
  assert.deepEqual(members().map(row => row.status), ['draft', 'draft'])
  assert.match(receipts[0].text, /更新胶囊《周末选题》/)
  applyOps(state, [{ op: 'schedule_item', id: 'seed_1', scheduledAt: '2026-11-05T09:00:00.000Z' }])
  applyOps(state, [{ op: 'schedule_item', id: 'seed_1', scheduledAt: null }])
  assert.deepEqual(members().map(row => row.scheduledAt), [null, null])
})

test('胶囊排期设置按整体走:提醒开关镜像到所有成员,「知道了」整张写', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }])
  const capsule = state.capsules[0]
  const members = () => state.items.filter(row => capsule.itemIds.includes(row.id))
  const when = '2026-11-05T09:00:00.000Z'

  applyOps(state, [{ op: 'schedule_item', id: 'seed_1', scheduledAt: when }])
  assert.deepEqual(members().map(row => row.reminder), [true, true])

  applyOps(state, [{ op: 'update_item', id: 'seed_2', reminder: false }])
  assert.deepEqual(members().map(row => row.reminder), [false, false])

  applyOps(state, [{ op: 'schedule_item', id: 'seed_1', scheduledAt: when, autoProduce: true, autoDispatch: true }])
  assert.deepEqual(members().map(row => [row.autoProduce, row.autoDispatch]), [[undefined, undefined], [undefined, undefined]])

  const ack = applyOps(state, [{ op: 'ack_reminder', id: 'seed_2' }])
  assert.deepEqual(ack.errors, [])
  assert.deepEqual(ack.receipts, [])
  const stamps = members().map(row => row.remindedAt)
  assert.equal(new Set(stamps).size, 1, '整张胶囊用同一个回执时间')
  assert.ok(!Number.isNaN(Date.parse(stamps[0])), '回执是真实时间')
  assert.ok(state.items.find(row => row.id === 'seed_3').remindedAt === undefined, '不在胶囊里的灵感不受影响')
})

test('胶囊成稿一次落齐所有成员;不在胶囊里的灵感不被引用', () => {
  const state = seed()
  applyOps(state, [{ op: 'add_capsule', name: '周末选题', itemIds: ['seed_1', 'seed_2'] }])
  const { receipts } = applyOps(state, [{ op: 'create_work', capsuleIds: [state.capsules[0].id] }])
  const work = state.works.find(row => row.id === receipts[0].target)
  assert.deepEqual(work.sourceItemIds.sort(), ['seed_1', 'seed_2'].sort())
  assert.ok(state.items.filter(row => ['seed_1', 'seed_2'].includes(row.id)).every(row => !row.production && !row.publishedAt))
  assert.match(receipts[0].text, /开始成稿/)
  assert.equal(state.items.find(row => row.id === 'seed_3').status, 'idea', '单张灵感不受影响')
})

test('示例默认从灵感开始,首装只留一条次日排期演示;迁移把存量示例退回待排期,自建条目与已写成稿的不动', () => {
  const fresh = buildSeed(NOW)
  const scheduled = fresh.items.filter(row => row.sample && row.scheduledAt)
  assert.equal(scheduled.length, 1, '首装只有一条排期演示')
  assert.equal(scheduled[0].id, 'seed_2', '排期落在文件卡上')
  assert.equal(scheduled[0].reminder, true)
  assert.ok(fresh.items.filter(row => row.sample && !row.scheduledAt).every(row => row.status === 'idea' && !row.publishedAt && !row.production), '其余示例从灵感开始，不带成稿与发布')

  const state = seed()
  delete state.sampleScheduleReset
  const sample = state.items[0]
  sample.status = 'published'
  sample.scheduledAt = '2026-11-02T12:00:00.000Z'
  sample.publishedAt = '2026-11-02T12:00:00.000Z'
  const wrote = state.items[1]
  wrote.status = 'ready'
  wrote.scheduledAt = '2026-11-04T12:00:00.000Z'
  wrote.production = { article: '正文', rev: 1, status: 'done' }
  state.items.push({ id: 'own', kind: 'note', title: '自己记的', body: '', tags: [], status: 'published', personaIds: [], createdAt: NOW.toISOString(), scheduledAt: '2026-11-03T12:00:00.000Z', publishedAt: '2026-11-03T12:00:00.000Z' })
  migrateState(state)
  assert.equal(sample.status, 'idea')
  assert.equal(sample.scheduledAt, null)
  assert.ok(!sample.publishedAt, '示例不再带发布时间')
  assert.equal(wrote.scheduledAt, '2026-11-04T12:00:00.000Z', '已经写成稿的示例是真实产物,保持原样')
  const own = state.items.find(row => row.id === 'own')
  assert.equal(own.status, 'published', '自建条目不动')
  assert.equal(own.scheduledAt, '2026-11-03T12:00:00.000Z')
  assert.equal(state.sampleScheduleReset, true)

  sample.scheduledAt = '2026-12-01T12:00:00.000Z'
  sample.status = 'outline'
  migrateState(state)
  assert.equal(sample.scheduledAt, '2026-12-01T12:00:00.000Z')
})
