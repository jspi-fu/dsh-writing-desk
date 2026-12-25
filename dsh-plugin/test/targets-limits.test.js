import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLATFORM_LIMITS, limitsForTarget, XIAOHONGSHU_LIMITS, WEIXIN_LIMITS } from '../src/platforms.js'
import { sanitizeTargetSnapshot } from '../src/targets-schema.js'

test('目标快照保留合法 limits，丢弃非法值', () => {
  const snapshot = sanitizeTargetSnapshot({
    platforms: [{
      id: 'xiaohongshu', name: '小红书', authenticated: true,
      limits: { titleMax: 30, bodyMax: '1000', tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [0.75, 99] },
    }],
    cms: [{
      id: 'cms_blog', type: 'wordpress', name: '博客', url: 'https://blog.example.com', username: 'me', connected: true,
      limits: { bodyMax: 5000, unknown: 1 },
    }],
  })
  assert.deepEqual(snapshot.platforms[0].limits, { titleMax: 30, tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [0.75] })
  assert.deepEqual(snapshot.cms[0].limits, { bodyMax: 5000 })
})

test('内置平台 limits 是明确的兜底值', () => {
  assert.deepEqual(WEIXIN_LIMITS, { titleMax: 64, bodyMax: 30000, digestMax: 120, coverTextMax: 40, coverRatios: [2.35, 1] })
  assert.deepEqual(XIAOHONGSHU_LIMITS, { titleMax: 20, bodyMax: 1000, tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [0.75] })
  assert.equal(PLATFORM_LIMITS.weixin.titleMax, 64)
  assert.equal(PLATFORM_LIMITS.xiaohongshu.bodyMax, 1000)
})

test('limitsForTarget 把目标局部 limits 合并到内置 fallback', () => {
  const merged = limitsForTarget('xiaohongshu', { platforms: [{ id: 'xiaohongshu', limits: { titleMax: 30 } }] })
  assert.equal(merged.titleMax, 30)
  assert.equal(merged.bodyMax, 1000)
  assert.equal(merged.tagsMax, 10)
  assert.deepEqual(limitsForTarget('zhihu', { platforms: [] }), {})
})

test('CMS 站点 id 与平台同名时不套平台 fallback', () => {
  const limits = limitsForTarget('weixin', { platforms: [], cms: [{ id: 'weixin', type: 'wordpress' }] })
  assert.deepEqual(limits, {})
})

test('imagesMin 大于 imagesMax 时丢弃矛盾区间', () => {
  const snapshot = sanitizeTargetSnapshot({ platforms: [{ id: 'xiaohongshu', limits: { imagesMin: 100, imagesMax: 1 } }] })
  assert.equal(snapshot.platforms[0].limits, undefined)
})