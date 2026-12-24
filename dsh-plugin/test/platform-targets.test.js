import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { platformEntries, siteInitial } from '../client/platform-targets.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'

test('平台清单先列出 21 个内置平台，每个都带本地图标', () => {
  const rows = platformEntries(null)
  assert.equal(rows.length, Object.keys(BRIDGE_ADAPTERS).length)
  assert.deepEqual(rows.map(row => row.id), Object.keys(BRIDGE_ADAPTERS))
  assert.ok(rows.every(row => row.kind === 'platform'))
  const icons = readdirSync(new URL('../assets/platform-icons/', import.meta.url)).filter(name => name.endsWith('.png'))
  assert.equal(icons.length, Object.keys(BRIDGE_ADAPTERS).length)
})

test('自建站接在内置平台后面，保留自定义图标与连接状态', () => {
  const rows = platformEntries({ cms: [
    { id: 'cms_blog', name: '我的博客', connected: true },
    { id: 'cms_notes', name: '', url: 'https://notes.example', connected: false },
  ] }, { cms_blog: '/writing-desk/files/f_icon.png' })
  const blog = rows.find(row => row.id === 'cms_blog')
  const notes = rows.find(row => row.id === 'cms_notes')
  assert.equal(blog.kind, 'site')
  assert.equal(blog.icon, '/writing-desk/files/f_icon.png')
  assert.equal(blog.connected, true)
  assert.equal(notes.name, 'https://notes.example')
  assert.equal(notes.icon, '')
  assert.equal(notes.connected, false)
})

test('首字色块取名字的第一个字符', () => {
  assert.equal(siteInitial('我的博客'), '我')
  assert.equal(siteInitial('  Notes'), 'N')
  assert.equal(siteInitial(''), '·')
})
