import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

test('limitsForTarget 把目标局部 limits 合并到内置 fallback', () => {
  const merged = limitsForTarget('xiaohongshu', { platforms: [{ id: 'xiaohongshu', limits: { titleMax: 30 } }] })
  assert.equal(merged.titleMax, 30)
  assert.equal(merged.bodyMax, 1000)
  assert.equal(merged.tagsMax, 10)
  assert.deepEqual(limitsForTarget('zhihu', { platforms: [] }), {})
})

test('内置 fallback 与小红书适配器常量一致', () => {
  const source = readFileSync(new URL('../../browser-extension/packages/core/src/adapters/platforms/private/xiaohongshu.ts', import.meta.url), 'utf8')
  const constant = name => Number(new RegExp(`const ${name} = (\\d+)`).exec(source)?.[1])
  assert.equal(XIAOHONGSHU_LIMITS.titleMax, constant('TITLE_LIMIT'))
  assert.equal(XIAOHONGSHU_LIMITS.bodyMax, constant('BODY_LIMIT'))
  assert.equal(XIAOHONGSHU_LIMITS.tagsMax, constant('MAX_TAGS'))
  assert.equal(XIAOHONGSHU_LIMITS.imagesMax, constant('MAX_IMAGES'))
  assert.equal(XIAOHONGSHU_LIMITS.imagesMin, 1)
  assert.deepEqual(WEIXIN_LIMITS, PLATFORM_LIMITS.weixin)
  assert.equal(WEIXIN_LIMITS.titleMax, 64)
  assert.equal(WEIXIN_LIMITS.bodyMax, 30000)
  assert.equal(WEIXIN_LIMITS.digestMax, 120)
})