import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { platformEntries, siteInitial } from '../client/platform-targets.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'

test('未登录时平台清单为空，内置平台图标齐全', () => {
  assert.deepEqual(platformEntries(null), [])
  const icons = readdirSync(new URL('../assets/platform-icons/', import.meta.url)).filter(name => name.endsWith('.png'))
  assert.equal(icons.length, Object.keys(BRIDGE_ADAPTERS).length)
})

test('平台清单只列已登录平台并保留本地图标', () => {
  const rows = platformEntries({
    platforms: [
      { id: 'weixin', name: '公众号', authenticated: true },
      { id: 'zhihu', name: '知乎', authenticated: false },
    ],
    cms: [],
    hidden: ['weixin'],
  })
  assert.deepEqual(rows, [])
  const visible = platformEntries({ platforms: [{ id: 'weixin', name: '公众号', authenticated: true }], cms: [] }, {}, { weixin: '/writing-desk/files/wx.png' })
  assert.equal(visible.length, 1)
  assert.equal(visible[0].kind, 'platform')
  assert.equal(visible[0].icon, '/writing-desk/files/wx.png')
  assert.equal(visible[0].connected, true)
})

test('自建站只列已连接站点，已有离线稿随 draftIds 保留', () => {
  const targets = { platforms: [], cms: [
    { id: 'cms_blog', name: '我的博客', connected: true },
    { id: 'cms_notes', name: '', url: 'https://notes.example', connected: false },
  ] }
  const rows = platformEntries(targets, { cms_blog: '/writing-desk/files/f_icon.png' }, {}, [], [], ['cms_notes'])
  const blog = rows.find(row => row.id === 'cms_blog')
  const notes = rows.find(row => row.id === 'cms_notes')
  assert.equal(blog.kind, 'site')
  assert.equal(blog.icon, '/writing-desk/files/f_icon.png')
  assert.equal(blog.connected, true)
  assert.equal(notes.name, 'https://notes.example')
  assert.equal(notes.connected, false)
  assert.equal(notes.canPublish, false)
})

test('首字色块取名字的第一个字符', () => {
  assert.equal(siteInitial('我的博客'), '我')
  assert.equal(siteInitial('  Notes'), 'N')
  assert.equal(siteInitial(''), '·')
})
