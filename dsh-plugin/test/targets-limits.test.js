import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sanitizeTargetSnapshot } from '../src/targets-schema.js'
import { PLATFORM_LIMITS, limitsForTarget } from '../src/platforms.js'

test('目标快照以数值白名单保留合法 limits，剔除未知与非法值', () => {
  const snapshot = sanitizeTargetSnapshot({
    platforms: [{
      id: 'xiaohongshu',
      name: '小红书',
      authenticated: true,
      limits: {
        titleMax: 20,
        bodyMax: 1000,
        tagsMax: 10,
        imagesMin: 1,
        imagesMax: 18,
        coverRatios: [0.75, 0.75, 99, -1],
        titleMin: -2,
        bodyMin: '10',
        unknown: 1,
      },
    }],
  })
  assert.deepEqual(snapshot.platforms[0].limits, {
    titleMax: 20,
    bodyMax: 1000,
    tagsMax: 10,
    imagesMin: 1,
    imagesMax: 18,
    coverRatios: [0.75],
  })
})

test('目标快照放行非 CMS 站点连接行并保留其 limits，秘密字段不落盘', () => {
  const snapshot = sanitizeTargetSnapshot({
    cms: [{
      id: 'cms_blog',
      type: 'ghost',
      name: '小站',
      url: 'https://blog.example.com',
      username: 'me',
      connected: true,
      password: 'secret',
      limits: { titleMax: 80, bodyMax: 5000 },
    }],
    connections: [{
      id: 'cms_notes',
      type: 'drupal',
      name: '笔记站',
      connected: false,
      token: 'secret-token',
      limits: { bodyMax: 3000 },
    }],
  })
  assert.equal(snapshot.cms[0].type, 'ghost')
  assert.deepEqual(snapshot.cms[0].limits, { titleMax: 80, bodyMax: 5000 })
  assert.equal(snapshot.cms[0].password, undefined)
  assert.deepEqual(snapshot.connections, [{
    id: 'cms_notes',
    type: 'drupal',
    name: '笔记站',
    url: '',
    username: '',
    connected: false,
    limits: { bodyMax: 3000 },
  }])
  assert.equal(snapshot.connections[0].token, undefined)
})

test('内置 fallback 与小红书适配器常量一致', () => {
  const source = readFileSync(new URL('../../browser-extension/packages/core/src/adapters/platforms/private/xiaohongshu.ts', import.meta.url), 'utf8')
  const constant = name => Number(new RegExp(`const ${name} = (\\d+)`).exec(source)?.[1])
  assert.equal(PLATFORM_LIMITS.xiaohongshu.titleMax, constant('TITLE_LIMIT'))
  assert.equal(PLATFORM_LIMITS.xiaohongshu.bodyMax, constant('BODY_LIMIT'))
  assert.equal(PLATFORM_LIMITS.xiaohongshu.tagsMax, constant('MAX_TAGS'))
  assert.equal(PLATFORM_LIMITS.xiaohongshu.imagesMax, constant('MAX_IMAGES'))
  assert.equal(PLATFORM_LIMITS.xiaohongshu.imagesMin, 1)
})

test('limitsForTarget 优先目标快照，缺失时回退内置常量', () => {
  const targets = {
    platforms: [{ id: 'xiaohongshu', limits: { titleMax: 12 } }],
    cms: [{ id: 'cms_blog', limits: { bodyMax: 5000 } }],
  }
  assert.deepEqual(limitsForTarget('xiaohongshu', targets), { titleMax: 12 })
  assert.deepEqual(limitsForTarget('cms_blog', targets), { bodyMax: 5000 })
  assert.deepEqual(limitsForTarget('xiaohongshu', null), PLATFORM_LIMITS.xiaohongshu)
  assert.deepEqual(limitsForTarget('general', targets), {})
  assert.deepEqual(limitsForTarget('zhihu', targets), {})
})
