import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrateMediaDesk, summarizeMediaDesk } from '../src/migrate.js'
import { buildSeed } from '../src/seed.js'

const NOW = new Date('2026-10-31T15:00:00+08:00')

function source() {
  return {
    activeStyleId: 'preset_x',
    angles: [{ id: 'case', name: '真实案例', hook: '一个人做了什么', prompt: '从具体的人切入' }],
    people: [{ id: 'newbie', name: '想入门的小林', role: '目标读者', note: '怕术语', traits: ['想要第一步'], tone: 0 }],
    styles: [{ id: 'preset_x', name: 'AI 科技博主', icon: '🤖', summary: '讲人话', tone: '清醒', words: ['说白了'], samples: ['我试了一下'], platforms: ['xiaohongshu'] }],
    items: [
      {
        id: 'seed_1', kind: 'image', title: '一条灵感', body: '正文', tags: ['AI', 'AI', '变现'],
        status: 'draft', angleId: 'case', personaIds: ['newbie'],
        media: { src: 'media-desk/assets/hills.jpg', w: 900, h: 620 },
        url: null, source: '路上想到', createdAt: '2026-11-09T01:00:00.000Z',
        scheduledAt: '2026-11-11T12:00:00.000Z', platform: '抖音', sample: true,
      },
      {
        id: 'seed_2', kind: 'quote', title: '一句引用', body: '', tags: [], status: 'idea',
        media: null, url: 'https://example.com/post', source: '读书', createdAt: '2026-11-08T03:14:00.000Z',
      },
    ],
  }
}

test('迁移概览按写作台口径归类,quote 算笔记', () => {
  const summary = summarizeMediaDesk(source())
  assert.equal(summary.total, 2)
  assert.deepEqual(summary.kinds, { image: 1, note: 1 })
  assert.equal(summary.media, 1)
  assert.equal(summary.samples, 1)
  assert.equal(summary.scheduled, 1)
  assert.deepEqual(Object.keys(summary.entries), ['items'])
})

test('迁移条目:保留时间/状态/标签,不再带角度与读者;重复运行不重复添加', () => {
  const state = buildSeed(NOW)
  const before = { styles: state.styles.length, active: state.activeStyleId }
  const media = new Map([['media-desk/assets/hills.jpg', { src: 'writing-desk/files/md-hills.jpg' }]])
  const result = migrateMediaDesk(state, source(), { media, now: '2026-11-18T00:00:00.000Z', includeSamples: true })
  assert.deepEqual(result, { added: 2, skipped: 0, missingMedia: 0 })
  const image = state.items.find(item => item.id === 'md-seed_1')
  assert.equal(image.kind, 'image')
  assert.deepEqual(image.tags, ['AI', '变现'])
  assert.equal(image.status, 'draft')
  assert.equal(image.createdAt, '2026-11-09T01:00:00.000Z')
  assert.equal(image.scheduledAt, '2026-11-11T12:00:00.000Z')
  assert.equal(image.platform, null, '写作台没有抖音这个发布平台')
  assert.equal(image.media.src, 'writing-desk/files/md-hills.jpg')
  assert.equal(image.media.w, 900)
  assert.equal(image.sample, true, '源数据是示例的，迁移后仍可一键清空')
  assert.equal('angleId' in image, false)
  assert.equal('personaIds' in image, false)
  assert.equal(state.styles.length, before.styles, '旧媒体工作台的风格卡不再迁移')
  assert.equal(state.activeStyleId, before.active, '默认文风不随迁移改变')
  assert.equal('people' in state, false)
  assert.equal('angles' in state, false)
  const quote = state.items.find(item => item.id === 'md-seed_2')
  assert.equal(quote.kind, 'note')
  assert.equal(quote.url, 'https://example.com/post')
  assert.equal(quote.media, null)
  assert.equal(quote.sample, false)
  const again = migrateMediaDesk(state, source(), { media, now: '2026-11-19T00:00:00.000Z', includeSamples: true })
  assert.deepEqual(again, { added: 0, skipped: 2, missingMedia: 0 })
  assert.equal(state.items.filter(item => item.id.startsWith('md-')).length, 2)
  assert.equal(state.migrations['dsh-media-desk'], '2026-11-19T00:00:00.000Z')
})

test('迁移可以只搬选中的分组,没勾排期时旧状态不复活', () => {
  const state = buildSeed(NOW)
  const before = { styles: state.styles.length, active: state.activeStyleId }
  const media = new Map([['media-desk/assets/hills.jpg', { src: 'writing-desk/files/md-hills.jpg' }]])
  const result = migrateMediaDesk(state, source(), {
    media,
    now: NOW.toISOString(),
    selection: { items: true, schedule: false },
    includeSamples: true,
  })
  assert.deepEqual(result, { added: 2, skipped: 0, missingMedia: 0 })
  const image = state.items.find(item => item.id === 'md-seed_1')
  assert.equal(image.status, 'idea')
  assert.equal(image.scheduledAt, null)
  assert.equal(image.platform, null)
  assert.equal(state.styles.length, before.styles)
  assert.equal(state.activeStyleId, before.active)
})

test('不勾灵感时不搬任何条目', () => {
  const state = buildSeed(NOW)
  const result = migrateMediaDesk(state, source(), { now: NOW.toISOString(), includeSamples: true, selection: { items: false, schedule: true } })
  assert.equal(result.added, 0)
  assert.equal(state.items.some(item => item.id.startsWith('md-')), false)
})

test('媒体文件缺失时条目仍迁移,只丢掉媒体', () => {
  const state = buildSeed(NOW)
  const result = migrateMediaDesk(state, source(), { now: NOW.toISOString(), includeSamples: true })
  assert.equal(result.missingMedia, 1)
  const image = state.items.find(item => item.id === 'md-seed_1')
  assert.equal(image.media, null)
  assert.equal(image.title, '一条灵感')
})

test('概览给出逐条清单,供设置页勾选具体内容', () => {
  const summary = summarizeMediaDesk(source())
  assert.deepEqual(summary.entries.items.map(row => row.key), ['0', '1'])
  assert.equal(summary.entries.items[0].name, '一条灵感')
  assert.equal(summary.entries.items[0].sample, true)
  assert.equal(summary.entries.items[1].media, false)
  assert.equal(summary.entries.angles, undefined)
  assert.equal(summary.entries.people, undefined)
  assert.equal(summary.entries.styles, undefined)
})

test('按 selectionIds 只搬指定的单条内容,排期也能逐条挑', () => {
  const state = buildSeed(NOW)
  const result = migrateMediaDesk(state, source(), {
    now: NOW.toISOString(),
    includeSamples: true,
    selectionIds: { items: ['0'], schedule: [] },
  })
  assert.equal(result.added, 1)
  assert.equal(state.items.some(row => row.id === 'md-seed_2'), false)
  const image = state.items.find(row => row.id === 'md-seed_1')
  assert.equal(image.status, 'idea')
  assert.equal(image.scheduledAt, null)
})

test('默认不搬示例数据,打开包含示例数据后才搬', () => {
  const state = buildSeed(NOW)
  const first = migrateMediaDesk(state, source(), { now: NOW.toISOString() })
  assert.equal(first.added, 1)
  assert.equal(state.items.some(row => row.id === 'md-seed_1'), false)
  const second = migrateMediaDesk(state, source(), { now: NOW.toISOString(), includeSamples: true })
  assert.equal(second.added, 1)
  assert.ok(state.items.some(row => row.id === 'md-seed_1' && row.sample === true))
})