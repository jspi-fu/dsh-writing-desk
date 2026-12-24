import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSeed, migrateState } from '../src/seed.js'
import { applyOps } from '../src/ops.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'
import { PLATFORM_STYLE_PRESETS, seedPresets } from '../src/style-presets.js'
import { parseStyleMd, serializeStyleMd } from '../src/skill-package.js'
import { styleForPlatform } from '../src/style.js'
import { Store } from '../src/store.js'

const NOW = new Date('2026-10-31T15:00:00+08:00')

test('平台文风预设覆盖全部内置平台，且每个平台只绑定一次', () => {
  const styles = seedPresets()
  assert.equal(styles.length, 6)
  assert.equal(PLATFORM_STYLE_PRESETS.length, 6)
  const ids = styles.flatMap(style => style.platforms ?? [])
  assert.equal(ids.length, Object.keys(BRIDGE_ADAPTERS).length)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of Object.keys(BRIDGE_ADAPTERS)) assert.ok(ids.includes(id), id)
})

test('按目标平台取文风，未绑定平台和通用稿回落到默认文风', () => {
  const state = buildSeed(NOW)
  assert.equal(styleForPlatform(state, 'weixin').name, '深度叙事')
  assert.equal(styleForPlatform(state, 'xiaohongshu').name, '图片笔记')
  assert.equal(styleForPlatform(state, 'cms_wordpress_123').name, '深度叙事')
  assert.equal(styleForPlatform(state, 'general').name, '深度叙事')
})

test('风格文件读写 platforms，不把平台写成正文', () => {
  const style = {
    id: 'st_1', name: '科技长文', icon: 'cpu', preset: false, sample: false,
    platforms: ['weixin', 'zhihu'],
    summary: '整体', tone: '语气', sentences: '句式', opening: '开头',
    structure: '结构', logic: '逻辑', story: '讲述', flow: '衔接',
    words: [], avoid: [], samples: [], prose: [],
  }
  const back = parseStyleMd(serializeStyleMd(style))
  assert.deepEqual(back.platforms, ['weixin', 'zhihu'])
  assert.equal(back.summary, '整体')
})

test('改绑平台是原子的：冲突先报错，确认后从旧文风移出', () => {
  const state = buildSeed(NOW)
  const first = applyOps(state, [{ op: 'update_style', id: 'preset_image_note', platforms: ['weixin'] }])
  assert.equal(first.errors.length, 1)
  assert.match(first.errors[0], /已绑定/)
  const second = applyOps(state, [{ op: 'update_style', id: 'preset_image_note', platforms: ['weixin'], reassign: true }])
  assert.equal(second.errors.length, 0)
  assert.deepEqual(state.styles.find(row => row.id === 'preset_deep_story').platforms, ['sspai', 'yuque'])
  assert.deepEqual(state.styles.find(row => row.id === 'preset_image_note').platforms, ['weixin'])
})

test('旧版内容风格在读状态时清除，默认文风落到剩余的卡', () => {
  const old = {
    items: [], styles: [
      { id: 'preset_ai_tech', name: 'AI 科技博主', preset: true, legacy: true },
      { id: 'st_mine', name: '我的风格' },
    ],
    activeStyleId: 'preset_ai_tech',
  }
  migrateState(old)
  assert.equal(old.styles.some(row => row.id === 'preset_ai_tech'), false)
  assert.equal(old.styles.some(row => row.id === 'st_mine'), true)
  assert.equal(old.activeStyleId, 'st_mine')
})

test('自建站也能绑定文风，并按站点 ID 取到同一张卡', () => {
  const state = buildSeed(NOW)
  const { errors } = applyOps(state, [{ op: 'update_style', id: 'preset_deep_story', platforms: ['weixin', 'sspai', 'yuque', 'cms_site_1'], reassign: true }])
  assert.equal(errors.length, 0)
  assert.ok(state.styles.find(row => row.id === 'preset_deep_story').platforms.includes('cms_site_1'))
  assert.equal(styleForPlatform(state, 'cms_site_1').name, '深度叙事')
})

test('站点图标写入 state，并只接受工作台文件地址', () => {
  const state = buildSeed(NOW)
  applyOps(state, [{ op: 'set_site_icon', siteId: 'cms_site_1', src: '/writing-desk/files/f_icon.png' }])
  assert.equal(state.siteIcons.cms_site_1, '/writing-desk/files/f_icon.png')
  applyOps(state, [{ op: 'set_site_icon', siteId: 'cms_site_1', src: 'https://example.com/icon.png' }])
  assert.equal(state.siteIcons.cms_site_1, undefined)
})

test('Store 保存前拒绝两份风格同时绑定同一平台', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wd-style-binding-'))
  try {
    const store = new Store(dir, { home: dir })
    const state = buildSeed(NOW)
    state.styles.push({ id: 'st_extra', name: '重复绑定', platforms: ['weixin'] })
    assert.throws(() => store.documents(state), /同时绑定/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
