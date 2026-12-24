import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import React from 'react'
import { lang, notifyLangChange, setHostLocaleBridge, setLanguagePreference, subscribeLang, t as translate, useLang } from '../client/i18n.js'
import { CORE } from '../client/en/core.js'
import { PAGES } from '../client/en/pages.js'
import { STUDIO } from '../client/en/studio.js'
import { EN } from '../client/en/index.js'
import { BRIDGE_ADAPTERS, PLATFORMS } from '../src/platforms.js'
import { STATUS_LABEL } from '../src/state.js'
import { PUBLICATION_LABEL } from '../src/work.js'

const CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/
const unescape = s => s.replaceAll("\\'", "'").replaceAll('\\"', '"').replaceAll('\\n', '\n')
const whitelist = new Set([...PLATFORMS, ...Object.values(BRIDGE_ADAPTERS), ...Object.values(STATUS_LABEL), ...Object.values(PUBLICATION_LABEL)])

function clientFiles() {
  const files = []
  const walk = dir => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${name.name}`
      if (name.isDirectory()) { if (!p.includes('/en')) walk(p); continue }
      if (/\.(js|jsx)$/.test(name.name)) files.push(p)
    }
  }
  walk(fileURLToPath(new URL('../client/', import.meta.url)))
  return files
}

test('client 的 t() 字面量都有英文词条', () => {
  const used = new Set()
  for (const file of clientFiles()) {
    const code = readFileSync(file, 'utf8')
    for (const match of code.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) used.add(unescape(match[1]))
  }
  const missing = [...used].filter(key => !(key in EN))
  assert.deepEqual(missing, [], '这些 t() 字面量在 client/en 里没有词条')
})

test('client 词典没有死词条', () => {
  const literals = new Set()
  for (const file of clientFiles()) {
    const code = readFileSync(file, 'utf8')
    for (const match of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) { const raw = unescape(match[1]); if (CJK.test(raw)) literals.add(raw) }
    for (const match of code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) { const raw = unescape(match[1]); if (CJK.test(raw)) literals.add(raw) }
    for (const match of code.matchAll(/`([^`]*)`/g)) { const raw = match[1].replace(/\$\{[^}]*\}/g, 'X'); if (CJK.test(raw)) literals.add(raw) }
  }
  for (const literal of [...literals]) literals.add(`${literal}|1`)
  const dead = Object.keys(EN).filter(key => !literals.has(key) && !whitelist.has(key))
  assert.deepEqual(dead, [], '这些词条没有任何代码路径能到达')
})

test('core/pages/studio 三个词典互不重复', () => {
  const seen = new Map()
  const repeats = []
  for (const [name, dict] of [['core', CORE], ['pages', PAGES], ['studio', STUDIO]]) {
    for (const key of Object.keys(dict)) {
      if (seen.has(key)) repeats.push(`${key}: ${seen.get(key)} 与 ${name}`)
      seen.set(key, name)
    }
  }
  assert.deepEqual(repeats, [], '重复 key 会被展开顺序悄悄覆盖')
})

test('locale 快照驱动语言与字典刷新，不依赖 DOM lang 属性', t => {
  let active = 'en', dictionary = 'first'
  const snapshots = []
  let notifications = 0
  t.mock.method(React, 'useSyncExternalStore', (_subscribe, snapshot) => { snapshots.push(snapshot()); return snapshot() })
  const unsubscribe = subscribeLang(() => { notifications++ })
  t.after(() => { unsubscribe(); setHostLocaleBridge(); setLanguagePreference('auto') })
  setLanguagePreference('auto')
  setHostLocaleBridge({ getLocale: () => ({ active }), translate: () => dictionary })
  assert.equal(lang(), 'en')
  assert.equal(useLang(), 'en')
  assert.equal(translate('图文创作台'), 'first')
  dictionary = 'second'
  notifyLangChange()
  assert.equal(useLang(), 'en')
  assert.notEqual(snapshots[0], snapshots[1])
  assert.equal(translate('图文创作台'), 'second')
  active = 'zh-CN'
  notifyLangChange()
  assert.equal(useLang(), 'zh')
  assert.equal(notifications, 3)
})

test('插件语言偏好不写入宿主全局语言', t => {
  let active = 'en'
  const writes = []
  t.after(() => { setHostLocaleBridge(); setLanguagePreference('auto') })
  setLanguagePreference('auto')
  setHostLocaleBridge({
    getLocale: () => ({ active }),
    setLocale: value => { writes.push(value); active = value },
  })
  for (const preference of ['zh', 'en', 'auto', 'zh', 'invalid']) setLanguagePreference(preference)
  assert.deepEqual(writes, [])
  assert.equal(active, 'en')
  assert.equal(lang(), 'en')
})

test('固定中英文独立翻译和插值，不受宿主翻译与语言变化覆盖', t => {
  let active = 'en', hostTranslations = 0
  t.after(() => { setHostLocaleBridge(); setLanguagePreference('auto') })
  setLanguagePreference('auto')
  setHostLocaleBridge({ getLocale: () => ({ active }), translate: () => { hostTranslations++; return 'host' } })
  setLanguagePreference('zh')
  assert.equal(lang(), 'zh')
  assert.equal(translate('图文创作台'), '图文创作台')
  assert.equal(translate('胶囊 {name}（{n} 条灵感）', { name: 'Alpha', n: 0 }), '胶囊 Alpha（0 条灵感）')
  active = 'zh-CN'
  notifyLangChange()
  assert.equal(lang(), 'zh')
  assert.equal(translate('图文创作台'), '图文创作台')
  setLanguagePreference('en')
  assert.equal(lang(), 'en')
  assert.equal(translate('图文创作台'), 'Writing Desk')
  assert.equal(translate('胶囊 {name}（{n} 条灵感）', { name: 'Alpha', n: 0 }), 'Capsule Alpha (0 ideas)')
  assert.equal(translate('工作台加载失败：{error}'), 'Couldn’t load Writing Desk: {error}')
  assert.equal(translate('missing {value} {unknown}', { value: false }), 'missing false {unknown}')
  active = 'en'
  notifyLangChange()
  assert.equal(lang(), 'en')
  assert.equal(translate('图文创作台'), 'Writing Desk')
  assert.equal(hostTranslations, 0)
})

test('相同有效语言切换自动与固定偏好也通知翻译来源变化', t => {
  const notifications = [], calls = []
  const vars = { name: 'Alpha', n: 1 }
  setLanguagePreference('auto')
  setHostLocaleBridge({
    getLocale: () => ({ active: 'en' }),
    translate: (key, values) => { calls.push([key, values]); return 'host' },
  })
  const unsubscribe = subscribeLang(() => { notifications.push([lang(), translate('图文创作台')]) })
  t.after(() => { unsubscribe(); setHostLocaleBridge(); setLanguagePreference('auto') })
  setLanguagePreference('en')
  setLanguagePreference('auto')
  setLanguagePreference('auto')
  assert.deepEqual(notifications, [['en', 'Writing Desk'], ['en', 'host']])
  assert.equal(translate('胶囊 {name}（{n} 条灵感）', vars), 'host')
  assert.equal(calls.at(-1)[0], '胶囊 {name}（{n} 条灵感）')
  assert.equal(calls.at(-1)[1], vars)
})

test('locale 桥与订阅可清理重建，清理后固定偏好仍有效', t => {
  let active = 'en', notifications = 0
  setLanguagePreference('auto')
  const unsubscribe = subscribeLang(() => { notifications++ })
  t.after(() => { unsubscribe(); setHostLocaleBridge(); setLanguagePreference('auto') })
  setHostLocaleBridge({ getLocale: () => ({ active }), translate: () => 'first' })
  assert.equal(translate('图文创作台'), 'first')
  setLanguagePreference('en')
  setHostLocaleBridge()
  assert.equal(lang(), 'en')
  assert.equal(translate('图文创作台'), 'Writing Desk')
  unsubscribe()
  const before = notifications
  active = 'zh-CN'
  setHostLocaleBridge({ getLocale: () => ({ active }), translate: () => 'second' })
  assert.equal(lang(), 'en')
  assert.equal(translate('图文创作台'), 'Writing Desk')
  setLanguagePreference('auto')
  assert.equal(lang(), 'zh')
  assert.equal(translate('图文创作台'), 'second')
  assert.equal(notifications, before)
})
