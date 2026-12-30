import assert from 'node:assert/strict'
import { test } from 'node:test'
import { importData, DATA_COLLECTIONS } from '../src/transfer.js'

function payload(data = {}) {
  return { format: 'dsh-writing-desk', version: 1, data }
}

function rule(overrides) {
  return { id: 's1', name: '标题', rule: '标题里要有动词', status: 'active', origin: 'manual', observation: '', evidence: '', support: 0, ...overrides }
}

test('默认导入跳过示例数据,同 id 跳过,并清掉悬空引用', () => {
  const state = { items: [{ id: 'a', title: '已有' }], capsules: [], skills: [], styles: [], skillProse: [] }
  const result = importData(state, payload({
    items: [{ id: 'a', title: '重复' }, { id: 'b', title: '示例灵感', sample: true }],
    capsules: [{ id: 'c1', name: '胶囊', itemIds: ['a', 'b', 'missing'] }],
    works: [], skills: [], styles: [],
  }))
  assert.deepEqual(Object.keys(result).sort(), ['added', 'platformsRemoved', 'proseLines'])
  assert.deepEqual(Object.keys(result.added).sort(), [...DATA_COLLECTIONS].sort())
  assert.equal(result.added.items, 0, '同 id 与示例都不导入')
  assert.deepEqual(state.items.map(row => row.id), ['a'])
  assert.deepEqual(state.capsules[0].itemIds, ['a'], '示例和缺失的引用都不留')
})

test('包含示例数据时连示例行一起导入,重复运行不重复添加', () => {
  const state = { items: [], capsules: [], skills: [], styles: [], skillProse: [] }
  const data = {
    items: [{ id: 'a', title: '我的灵感' }, { id: 'b', title: '示例灵感', sample: true }],
    capsules: [{ id: 'c1', name: '胶囊', itemIds: ['a', 'b'] }],
    works: [], skills: [], styles: [],
  }
  const first = importData(state, payload(data), { includeSamples: true })
  assert.equal(first.added.items, 2)
  assert.deepEqual(state.items.map(row => row.id), ['a', 'b'])
  assert.deepEqual(state.capsules[0].itemIds, ['a', 'b'])
  const second = importData(state, payload(data), { includeSamples: true })
  assert.equal(second.added.items, 0)
  assert.equal(state.items.length, 2)
})

test('规则只导入已确认的,按 ruleKey 合并并提升目标机候选规则', () => {
  const state = {
    skills: [
      rule({ id: 'mine', name: '标题', rule: '标题里要有动词' }),
      rule({ id: 'draft', name: '开头', rule: '先讲故事', status: 'proposed' }),
    ],
    styles: [], items: [], capsules: [], works: [], skillProse: [],
  }
  const result = importData(state, payload({
    skills: [
      rule({ id: 'other', name: '标题', rule: '标题里要有动词' }),
      rule({ id: 'candidate', name: '结尾', rule: '只留一个行动', status: 'proposed' }),
      rule({ id: 'draft', name: '开头', rule: '先讲故事' }),
      rule({ id: 'fresh', name: ' 重复  空格 ', rule: '  保持简短  ' }),
      rule({ id: 'mine', name: '标点', rule: '少用感叹号' }),
    ],
  }))
  assert.equal(result.added.skills, 3, '同 ruleKey 跳过,候选被提升,新规则新增两条且 id 冲突改名')
  assert.equal(state.skills.length, 4, '提升候选不算新增行')
  assert.equal(state.skills.filter(row => row.name === '标题').length, 1)
  assert.equal(state.skills.some(row => row.name === '结尾'), false, 'proposed 规则不导入')
  const promoted = state.skills.find(row => row.id === 'draft')
  assert.equal(promoted.status, 'active')
  assert.equal(promoted.sample, undefined)
  const fresh = state.skills.find(row => row.id === 'fresh')
  assert.equal(fresh.rule, '保持简短')
  const renamed = state.skills.find(row => row.name === '标点')
  assert.equal(renamed.id, 'mine#2', 'id 冲突时改名保留新规则')
})

test('文风卡片:同 id 跳过,平台冲突或未知站点绑定被摘掉并计数', () => {
  const state = {
    styles: [{ id: 'taken', name: '本机卡', platforms: ['weixin', 'zhihu'], summary: '本机' }],
    knownSites: [{ id: 'site-known', name: '我的站点' }],
    items: [], capsules: [], works: [], skills: [], skillProse: [], activeStyleId: 'taken', styleProposals: { x: {} },
  }
  const result = importData(state, payload({
    styles: [
      { id: 'taken', name: '改过的同名卡', platforms: ['xiaohongshu'] },
      { id: 'fresh', name: '导入卡', summary: '正文', platforms: ['weixin', 'xiaohongshu', 'site-known', 'site-cms', 'site-gone', 'bad id!'] },
    ],
    skillProse: [],
  }), { targets: { cms: [{ id: 'site-cms', name: 'CMS 站点' }] } })
  assert.equal(result.added.styles, 1)
  assert.equal(result.platformsRemoved, 3, 'weixin 冲突,site-gone 与非法 ID 被摘掉')
  assert.equal(state.styles.length, 2)
  assert.equal(state.styles[0].name, '本机卡', '同 id 文风卡不覆盖')
  assert.deepEqual(state.styles[0].platforms, ['weixin', 'zhihu'])
  const fresh = state.styles.find(row => row.id === 'fresh')
  assert.deepEqual(fresh.platforms, ['xiaohongshu', 'site-known', 'site-cms'])
  assert.equal(fresh.summary, '正文')
  assert.equal(state.activeStyleId, 'taken', '默认文风不被导入改变')
  assert.deepEqual(state.styleProposals, { x: {} })
})

test('没有 targets 与 knownSites 时自定义站点绑定会被摘掉', () => {
  const state = { styles: [{ id: 'a', platforms: ['zhihu'] }], items: [], capsules: [], works: [], skills: [], skillProse: [] }
  const result = importData(state, payload({ styles: [{ id: 'b', platforms: ['zhihu', 'site-unknown', 'weixin'] }] }))
  assert.equal(result.added.styles, 1)
  assert.equal(result.platformsRemoved, 2)
  assert.deepEqual(state.styles.find(row => row.id === 'b').platforms, ['weixin'])
})

test('skillProse 按去空白后的正文去重追加,保留原有行尾之外的文本', () => {
  const state = { items: [], capsules: [], works: [], skills: [], styles: [], skillProse: ['已有行 '] }
  const result = importData(state, payload({ skillProse: ['已有行', '  新行  ', '', '   ', '另一行'] }))
  assert.equal(result.proseLines, 2)
  assert.deepEqual(state.skillProse, ['已有行 ', '  新行', '另一行'])
})

test('示例规则默认跳过,勾选包含示例后导入但保留示例标记', () => {
  const state = { items: [], capsules: [], works: [], skills: [], styles: [], skillProse: [] }
  const data = { skills: [rule({ id: 'sample-rule', name: '示例', rule: '示例规则', sample: true })] }
  assert.equal(importData(state, payload(data)).added.skills, 0)
  assert.equal(importData(state, payload(data), { includeSamples: true }).added.skills, 1)
  assert.equal(state.skills[0].sample, true)
})
