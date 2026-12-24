import assert from 'node:assert/strict'
import { test } from 'node:test'
import { platformCatalog, rememberKnownSites } from '../src/platform-catalog.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'

test('platformCatalog：内置平台始终在列，登录与隐藏只影响发布', () => {
  const styles = [{ id: 'st_1', name: '深度叙事', platforms: ['weixin'] }]
  const rows = platformCatalog({
    targets: { platforms: [{ id: 'weixin', name: '公众号', authenticated: false }], cms: [], hidden: ['zhihu'] },
    styles,
    siteIcons: { weixin: '/writing-desk/files/weixin.png' },
  })
  assert.equal(rows.filter(row => row.kind === 'platform').length, Object.keys(BRIDGE_ADAPTERS).length)
  const weixin = rows.find(row => row.id === 'weixin')
  assert.equal(weixin.name, '公众号')
  assert.equal(weixin.icon, '/writing-desk/files/weixin.png')
  assert.equal(weixin.styleId, 'st_1')
  assert.equal(weixin.styleName, '深度叙事')
  assert.equal(weixin.state, 'login')
  assert.equal(weixin.canWrite, true)
  assert.equal(weixin.canPublish, false)
  assert.match(weixin.reason, /未登录/)
  const zhihu = rows.find(row => row.id === 'zhihu')
  assert.equal(zhihu.state, 'hidden')
  assert.equal(zhihu.canPublish, false)
})

test('platformCatalog：站点连接与本地缓存站点都保留可见', () => {
  const rows = platformCatalog({
    targets: {
      platforms: [],
      cms: [
        { id: 'site_1', name: '我的博客', connected: true },
        { id: 'site_2', name: '旧站', connected: false },
      ],
      hidden: [],
    },
    siteIcons: { site_1: '/writing-desk/files/a.png' },
    knownSites: [{ id: 'site_3', name: '离线站', lastSeenAt: '2026-12-01T00:00:00.000Z' }],
  })
  const live = rows.find(row => row.id === 'site_1')
  assert.equal(live.kind, 'site')
  assert.equal(live.state, 'ready')
  assert.equal(live.canPublish, true)
  const offline = rows.find(row => row.id === 'site_2')
  assert.equal(offline.state, 'offline')
  assert.equal(offline.canPublish, false)
  assert.match(offline.reason, /站点未连接/)
  const stale = rows.find(row => row.id === 'site_3')
  assert.equal(stale.kind, 'site')
  assert.equal(stale.name, '离线站')
  assert.equal(stale.state, 'stale')
  assert.equal(stale.canPublish, false)
  assert.match(stale.reason, /失效|未连接/)
})

test('platformCatalog：目标快照缺失时平台仍可写稿但发布状态未知', () => {
  const rows = platformCatalog({})
  const platform = rows.find(row => row.id === 'xiaohongshu')
  assert.equal(platform.state, 'unknown')
  assert.equal(platform.canWrite, true)
  assert.equal(platform.canPublish, false)
  assert.equal(rows.length, Object.keys(BRIDGE_ADAPTERS).length)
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