import assert from 'node:assert/strict'
import test from 'node:test'
import { marqueeRect, overlapsRect, startsMarquee, toLocalRect } from '../client/marquee.js'

const node = (className, parentElement = null) => ({
  className,
  parentElement,
  closest(selector) {
    const names = selector.split(',').map(name => name.trim().replace(/^\./, ''))
    for (let current = this; current; current = current.parentElement) if (names.includes(current.className)) return current
    return null
  },
})

test('框选只从墙面空白处起手，卡片与胶囊把手势留给自己的点击', () => {
  const wall = node('md-wallscroll')
  const cell = node('md-wall-cell', wall)
  const card = node('md-tile', cell)
  const title = node('md-tile-title', card)
  const button = node('md-tile-check', card)
  assert.equal(startsMarquee(wall), true)
  assert.equal(startsMarquee(node('md-wall', wall)), true)
  assert.equal(startsMarquee(card), false)
  assert.equal(startsMarquee(title), false)
  assert.equal(startsMarquee(button), false)
})

test('框选坐标相对墙面容器计算，嵌套窗口不偏移', () => {
  const viewport = marqueeRect({ x: 160, y: 110 }, { x: 320, y: 260 })
  assert.deepEqual(viewport, { left: 160, top: 110, right: 320, bottom: 260, width: 160, height: 150 })
  assert.deepEqual(toLocalRect(viewport, { left: 120, top: 80 }), { left: 40, top: 30, width: 160, height: 150 })
})

test('框选只在实际面积重叠时命中卡片', () => {
  const selection = { left: 10, top: 10, right: 100, bottom: 100 }
  assert.equal(overlapsRect(selection, { left: 100, top: 30, right: 160, bottom: 90 }), false)
  assert.equal(overlapsRect(selection, { left: 99, top: 30, right: 160, bottom: 90 }), true)
})
