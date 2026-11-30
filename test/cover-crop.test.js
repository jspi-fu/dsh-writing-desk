// 封面取景算法(ADR 0026):框选决定取景范围,比例决定窗口形状;发布侧适配器同一套。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COVER_RATIOS, FULL_CROP, cropWindow, normalizeCrop } from '../client/cover-crop.js'

const size = win => ({ w: win.x2 - win.x1, h: win.y2 - win.y1 })

test('公众号图文只有两个封面比例:2.35:1 头图与 1:1 转发卡片', () => {
  assert.deepEqual(COVER_RATIOS.map(row => row.ratio), [2.35, 1])
  assert.deepEqual(COVER_RATIOS.map(row => row.field), ['cdn_235_1_url0', 'cdn_1_1_url0'])
})

test('normalizeCrop:两端排序、夹在 0~1、面积过小视为没有', () => {
  assert.deepEqual(normalizeCrop({ x1: 0.8, y1: 0.9, x2: 0.2, y2: 0.1 }), { x1: 0.2, y1: 0.1, x2: 0.8, y2: 0.9 })
  assert.deepEqual(normalizeCrop({ x1: -1, y1: -1, x2: 2, y2: 2 }), FULL_CROP)
  assert.equal(normalizeCrop({ x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.9 }), null, '窄成一条缝不算框选')
  assert.equal(normalizeCrop({ x1: 0, y1: 0, x2: 1 }), null)
  assert.equal(normalizeCrop(null), null)
})

test('整图框选等价于居中裁:方形图 2.35 满宽、1:1 满图', () => {
  const head = cropWindow(FULL_CROP, 2.35, 1)
  assert.equal(head.x1, 0)
  assert.equal(head.x2, 1)
  assert.ok(Math.abs(size(head).h - 1 / 2.35) < 1e-9)
  assert.ok(Math.abs((head.y1 + head.y2) / 2 - 0.5) < 1e-9, '纵向居中')
  assert.deepEqual(cropWindow(FULL_CROP, 1, 1), FULL_CROP)
})

test('框选区域决定取景:左上四分之一框选的窗口落在框内且不超框', () => {
  const roi = { x1: 0, y1: 0, x2: 0.5, y2: 0.5 }
  assert.deepEqual(cropWindow(roi, 1, 1), roi)
  // 方形框里放 2.35:宽受限,窗宽 = 框宽 0.5,窗高 = 0.5/2.35
  const head = cropWindow(roi, 2.35, 1)
  assert.ok(Math.abs(size(head).w - 0.5) < 1e-9)
  assert.ok(Math.abs(size(head).h - 0.5 / 2.35) < 1e-9)
  assert.ok(head.x1 >= 0 && head.x2 <= 1, '窗口不越出图片')
})

test('窗口始终落在框选区域内(各种图片比例与框选都不越界)', () => {
  const rois = [
    { x1: 0, y1: 0, x2: 1, y2: 1 },
    { x1: 0.1, y1: 0.2, x2: 0.45, y2: 0.9 },
    { x1: 0.55, y1: 0.05, x2: 0.95, y2: 0.35 },
  ]
  for (const roi of rois) {
    for (const aspect of [0.5, 1, 1.5, 2, 3, 4 / 3]) {
      for (const { ratio } of COVER_RATIOS) {
        const win = cropWindow(roi, ratio, aspect)
        const eps = 1e-9
        assert.ok(win.x1 >= roi.x1 - eps && win.x2 <= roi.x2 + eps, `x 越界 roi=${JSON.stringify(roi)} aspect=${aspect}`)
        assert.ok(win.y1 >= roi.y1 - eps && win.y2 <= roi.y2 + eps, `y 越界 roi=${JSON.stringify(roi)} aspect=${aspect}`)
        assert.ok(win.x1 >= 0 && win.x2 <= 1 && win.y1 >= 0 && win.y2 <= 1, '不越出图片')
        // 归一化窗口换回真实宽高比必须等于目标比例
        const real = (win.x2 - win.x1) * aspect / (win.y2 - win.y1)
        assert.ok(Math.abs(real - ratio) < 1e-9, `比例不对 got=${real} want=${ratio}`)
      }
    }
  }
})

test('图片宽高比缺失或非法时按 1 处理,不抛错', () => {
  for (const aspect of [undefined, 0, -2, NaN, Infinity]) {
    const win = cropWindow(FULL_CROP, 1, aspect)
    assert.ok(Number.isFinite(win.x2) && Number.isFinite(win.y2))
  }
})
