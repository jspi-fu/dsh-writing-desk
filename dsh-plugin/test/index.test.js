import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { marketInstallTarget, parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { latestMarketVersion } from '../../scripts/index-entry.mjs'

const INDEX_URL = 'https://raw.githubusercontent.com/jspi-fu/dsh-writing-desk/main/index.json'

const doc = (overrides = {}) => ({
  'dist-tags': { latest: '2.6.2' },
  time: { '2.6.2': '2026-11-08T04:13:33.815Z' },
  versions: {
    '2.6.2': { name: '@jspi-fu/dsh-writing-desk', version: '2.6.2', engines: { dsh: '>=0.2.1-rc.5 <0.3.0' } },
  },
  ...overrides,
})

test('index.json：官方校验器接受，安装地址指向 npm 上的 @jspi-fu/dsh-writing-desk', () => {
  const index = JSON.parse(readFileSync(new URL('../../index.json', import.meta.url), 'utf8'))
  const parsed = parseMarketIndex(index, INDEX_URL)
  assert.equal(parsed.plugins.length, 1)
  const [plugin] = parsed.plugins
  assert.equal(plugin.name, '@jspi-fu/dsh-writing-desk')
  const [version] = plugin.versions
  assert.match(marketInstallTarget(plugin.name, version).spec, /^@jspi-fu\/dsh-writing-desk@\d+\.\d+\.\d+$/)
})

test('index.json：列表属于当前包，生成器只读取 registry 的发布元数据', () => {
  const index = JSON.parse(readFileSync(new URL('../../index.json', import.meta.url), 'utf8'))
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const plugin = index.plugins.find(entry => entry.name === manifest.name)
  assert.ok(plugin, 'index.json 里没有当前包名')
  const script = readFileSync(new URL('../../scripts/build-index.mjs', import.meta.url), 'utf8')
  assert.match(script, /plugin\.versions = \[latestMarketVersion\(registry\)\]/)
  assert.doesNotMatch(script, /manifest\.engines/)
})

test('latestMarketVersion：取最新发布，发布时间转成 Unix 秒，engines 用发布时的声明', () => {
  assert.deepEqual(latestMarketVersion(doc()), {
    version: '2.6.2',
    publishTimestamp: 1794111213,
    source: { type: 'npm' },
    engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
  })
})

test('latestMarketVersion：没有 latest 标签就报错', () => {
  assert.throws(() => latestMarketVersion(doc({ 'dist-tags': {} })), /latest/)
})

test('latestMarketVersion：最新版不在 versions 里就报错', () => {
  assert.throws(() => latestMarketVersion(doc({ 'dist-tags': { latest: '9.9.9' } })), /9\.9\.9/)
})

test('latestMarketVersion：发布版没有 engines.dsh 就报错', () => {
  const broken = doc({ versions: { '2.6.2': { name: '@jspi-fu/dsh-writing-desk', version: '2.6.2' } } })
  assert.throws(() => latestMarketVersion(broken), /engines\.dsh/)
})

test('latestMarketVersion：发布时间缺失或读不出就报错', () => {
  assert.throws(() => latestMarketVersion(doc({ time: {} })), /发布时间/)
  assert.throws(() => latestMarketVersion(doc({ time: { '2.6.2': 'soon' } })), /发布时间/)
})

test('官方校验器：engines.dsh 不是 SemVer 区间时整份索引被拒', () => {
  const index = {
    format: 1,
    title: { en: 'Writing Desk', zh: '图文创作台' },
    metadata: {},
    plugins: [{
      name: '@jspi-fu/dsh-writing-desk',
      metadata: {},
      versions: [{ version: '2.6.2', publishTimestamp: 1794111213, source: { type: 'npm' }, engines: { dsh: 'not a range at all' } }],
    }],
  }
  assert.throws(() => parseMarketIndex(index, INDEX_URL), /\$\.plugins\[0\]\.versions\[0\]\.engines\.dsh/)
})

test('官方校验器：分类没在 metadata 里声明时整份索引被拒', () => {
  const index = {
    format: 1,
    title: 'Writing Desk',
    metadata: {},
    plugins: [{
      name: '@jspi-fu/dsh-writing-desk',
      metadata: { category: 'content-creation' },
      versions: [{ version: '2.6.2', publishTimestamp: 1794111213, source: { type: 'npm' }, engines: { dsh: '>=0.2.1-rc.5 <0.3.0' } }],
    }],
  }
  assert.throws(() => parseMarketIndex(index, INDEX_URL), /category/)
})
