import assert from 'node:assert/strict'
import { test } from 'node:test'
import { platformCatalog, rememberKnownSites } from '../src/platform-catalog.js'

const targets = () => ({
  platforms: [
    { id: 'weixin', name: '公众号', authenticated: true },
    { id: 'zhihu', name: '知乎', authenticated: false },
  ],
  cms: [
    { id: 'site_1', name: '我的博客', connected: true },
    { id: 'site_2', name: '旧站', connected: false },
  ],
  hidden: [],
})

test('platformCatalog：只列出已登录平台并带绑定文风与图标', () => {
  const styles = [{ id: 'st_1', name: '深度叙事', platforms: ['weixin'] }]
  const rows = platformCatalog({
    targets: targets(),
    styles,
    siteIcons: { weixin: '/writing-desk/files/weixin.png' },
  })
  assert.deepEqual(rows.map(row => row.id), ['weixin', 'site_1'])
  const weixin = rows.find(row => row.id === 'weixin')
  assert.equal(weixin.name, '公众号')
  assert.equal(weixin.icon, '/writing-desk/files/weixin.png')
  assert.equal(weixin.styleId, 'st_1')
  assert.equal(weixin.styleName, '深度叙事')
  assert.equal(weixin.state, 'ready')
  assert.equal(weixin.canWrite, true)
  assert.equal(weixin.canPublish, true)
})

test('platformCatalog：已有稿件在平台登出后保留为未登录只读目标', () => {
  const rows = platformCatalog({ targets: targets(), draftIds: ['zhihu', 'site_2', 'general'] })
  const zhihu = rows.find(row => row.id === 'zhihu')
  assert.equal(zhihu.state, 'login')
  assert.equal(zhihu.canWrite, true)
  assert.equal(zhihu.canPublish, false)
  assert.match(zhihu.reason, /未登录/)
  const site = rows.find(row => row.id === 'site_2')
  assert.equal(site.state, 'offline')
  assert.equal(site.canPublish, false)
  assert.match(site.reason, /站点未连接/)
  assert.equal(rows.some(row => row.id === 'general'), false)
})

test('platformCatalog：隐藏目标与未登录目标不出现在当前目录', () => {
  const hidden = targets()
  hidden.hidden = ['weixin']
  const rows = platformCatalog({ targets: hidden })
  assert.deepEqual(rows.map(row => row.id), ['site_1'])
})

test('platformCatalog：目标快照缺失时没有可写平台', () => {
  assert.deepEqual(platformCatalog({}), [])
  assert.deepEqual(platformCatalog({ targets: null }), [])
})

test('rememberKnownSites：记录站点名、别名更新与上限', () => {
  const first = rememberKnownSites([], [{ id: 'site_1', name: '旧名' }], '2026-12-24T00:00:00.000Z')
  assert.equal(first.changed, true)
  assert.deepEqual(first.knownSites, [{ id: 'site_1', name: '旧名', lastSeenAt: '2026-12-24T00:00:00.000Z' }])
  const second = rememberKnownSites(first.knownSites, [{ id: 'site_1', name: '新名' }], '2026-12-25T00:00:00.000Z')
  assert.equal(second.changed, true)
  assert.deepEqual(second.knownSites, [{ id: 'site_1', name: '新名', lastSeenAt: '2026-12-24T00:00:00.000Z' }])
  const third = rememberKnownSites(second.knownSites, [{ id: 'site_1', name: '新名' }], '2026-12-26T00:00:00.000Z')
  assert.equal(third.changed, false)
  const many = Array.from({ length: 90 }, (_, i) => ({ id: `s_${i}`, name: `S${i}` }))
  const capped = rememberKnownSites([], many, '2026-12-24T00:00:00.000Z')
  assert.equal(capped.knownSites.length, 80)
  assert.equal(capped.knownSites[0].id, 's_10')
})
