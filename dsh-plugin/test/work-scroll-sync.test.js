import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkScroll } from '../client/scroll-sync.js'

function scroller(range) {
  const handlers = new Set()
  return {
    clientHeight: 100, scrollHeight: range + 100, scrollTop: 0,
    addEventListener(type, fn, options) { assert.equal(type, 'scroll'); assert.equal(options.passive, true); handlers.add(fn) },
    removeEventListener(type, fn) { assert.equal(type, 'scroll'); assert.ok(handlers.delete(fn)) },
    scroll() { handlers.forEach(fn => fn()) },
    get listeners() { return handlers.size },
  }
}

test('预览先到，编辑器三秒后挂载；两边按比例滚动，重新绑定无残留帧和监听', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const editor = scroller(800)
  const doc = scroller(0)
  const preview = doc.scrollingElement = scroller(2000)
  doc.defaultView = { requestAnimationFrame: fn => setTimeout(fn, 16), cancelAnimationFrame: clearTimeout }
  const scroll = createWorkScroll()
  scroll.setWide(true)
  scroll.setDocument(doc)
  setTimeout(() => scroll.setEditor(editor), 3000)
  t.mock.timers.tick(2999)
  assert.equal(doc.listeners, 0)
  t.mock.timers.tick(1)
  assert.equal(editor.listeners, 1)
  assert.equal(doc.listeners, 1)
  editor.scrollTop = 200
  editor.scroll()
  t.mock.timers.tick(16)
  assert.equal(preview.scrollTop, 500)
  preview.scrollTop = 1500
  doc.scroll()
  t.mock.timers.tick(16)
  assert.equal(editor.scrollTop, 600)
  editor.scrollTop = 800
  editor.scroll()
  scroll.setEditor(null)
  t.mock.timers.tick(16)
  assert.equal(preview.scrollTop, 1500)
  assert.equal(editor.listeners + doc.listeners, 0)
  const next = scroller(1000)
  scroll.setEditor(next)
  scroll.setEditor(next)
  assert.equal(doc.listeners, 1)
  preview.scrollTop = 1000
  doc.scroll()
  t.mock.timers.tick(16)
  assert.equal(next.scrollTop, 500)
  assert.equal(editor.scrollTop, 800)
  scroll.setWide(false)
  assert.equal(next.listeners + doc.listeners, 0)
  scroll.setWide(true)
  assert.equal(next.listeners + doc.listeners, 2)
  scroll.setDocument(null)
  assert.equal(next.listeners + doc.listeners, 0)
})
