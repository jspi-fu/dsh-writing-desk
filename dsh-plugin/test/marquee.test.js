import assert from 'node:assert/strict'
import test from 'node:test'
import { marqueeRect, toLocalRect, overlapsRect } from '../client/marquee.js'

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
