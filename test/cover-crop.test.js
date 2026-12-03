// 封面取景:两种真实比例各有自己一块锁定比例的框,拉拽只改位置与大小,形状不变。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COVER_RATIOS, fitCrop, normalizeCrop, normalizeCrops, resizeCrop, shiftCrop } from '../client/cover-crop.js'

const near = (got, want, message) => assert.ok(Math.abs(got - want) < 1e-9, `${message}: got=${got} want=${want}`)
const size = crop => ({ w: crop.x2 - crop.x1, h: crop.y2 - crop.y1 })
const realRatio = (crop, aspect) => (size(crop).w * aspect) / size(crop).h

test('公众号图文只有两个封面比例:2.35:1 头图与 1:1 转发卡片', () => {
  assert.deepEqual(COVER_RATIOS.map(row => row.key), ['head', 'card'])
  assert.deepEqual(COVER_RATIOS.map(row => row.ratio), [2.35, 1])
  assert.deepEqual(COVER_RATIOS.map(row => row.field), ['cdn_235_1_url0', 'cdn_1_1_url0'])
})

test('normalizeCrop:两端排序、夹在 0~1、面积过小视为没有', () => {
  assert.deepEqual(normalizeCrop({ x1: 0.8, y1: 0.9, x2: 0.2, y2: 0.1 }), { x1: 0.2, y1: 0.1, x2: 0.8, y2: 0.9 })
  assert.deepEqual(normalizeCrop({ x1: -1, y1: -1, x2: 2, y2: 2 }), { x1: 0, y1: 0, x2: 1, y2: 1 })
  assert.equal(normalizeCrop({ x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.9 }), null, '窄成一条缝不算取景')
  assert.equal(normalizeCrop({ x1: 0, y1: 0, x2: 1 }), null)
  assert.equal(normalizeCrop(null), null)
})

test('normalizeCrops:两个比例各一块,缺一块或有一块不合法就整体当没有', () => {
  const head = { x1: 0, y1: 0.3, x2: 1, y2: 0.7 }
  const card = { x1: 0.2, y1: 0.1, x2: 0.8, y2: 0.7 }
  assert.deepEqual(normalizeCrops({ head, card }), { head, card })
  assert.equal(normalizeCrops({ head }), null)
  assert.equal(normalizeCrops({ head, card: { x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.5 } }), null)
  assert.equal(normalizeCrops(null), null)
})

test('默认取景是整图里最大的居中框:方形图 2.35 满宽、1:1 满图', () => {
  const head = fitCrop(2.35, 1)
  near(head.x1, 0, '头图贴左')
  near(head.x2, 1, '头图满宽')
  near(size(head).h, 1 / 2.35, '头图高度按比例')
  near((head.y1 + head.y2) / 2, 0.5, '纵向居中')
  assert.deepEqual(fitCrop(1, 1), { x1: 0, y1: 0, x2: 1, y2: 1 })

  // 3:1 宽图里的 1:1 只能占三分之一宽,但能吃到整高
  const card = fitCrop(1, 3)
  near(size(card).w, 1 / 3, '方框宽度按图片比例收窄')
  near(size(card).h, 1, '方框吃满高度')
  near((card.x1 + card.x2) / 2, 0.5, '横向居中')
})

test('框始终锁在目标比例上,而且不越出图片', () => {
  for (const aspect of [0.5, 1, 4 / 3, 3, 5]) {
    for (const { ratio } of COVER_RATIOS) {
      const crop = fitCrop(ratio, aspect)
      near(realRatio(crop, aspect), ratio, `比例走样 aspect=${aspect} ratio=${ratio}`)
      const eps = 1e-9
      assert.ok(crop.x1 >= -eps && crop.x2 <= 1 + eps && crop.y1 >= -eps && crop.y2 <= 1 + eps, '不越出图片')
      assert.ok(normalizeCrop(crop), '产物仍是合法矩形')
    }
  }
})

test('整体位移:框内可自由挪,挪到边上就贴住,大小不变', () => {
  const start = fitCrop(1, 3)
  const moved = shiftCrop(start, 0.2, 0, 1, 3)
  near(moved.x1, start.x1 + 0.2, '横移照搬位移量')
  near(size(moved).w, size(start).w, '宽度不变')
  near(size(moved).h, size(start).h, '高度不变')

  const pinned = shiftCrop(start, 0.9, 0, 1, 3)
  near(pinned.x2, 1, '推到右边就贴边')
  near(pinned.x1, 1 - size(start).w, '宽度不缩水')
})

test('拉把手:对面那条边钉住,比例保持不变', () => {
  const start = fitCrop(2.35, 1)
  const draggedEast = resizeCrop(start, 'e', { x: 0.8, y: 0.5 }, 2.35, 1)
  near(draggedEast.x1, 0, '拉右边时左边不动')
  near(size(draggedEast).w, 0.8, '宽度跟着指针')
  near(realRatio(draggedEast, 1), 2.35, '比例不变')

  const draggedWest = resizeCrop(start, 'w', { x: 0.2, y: 0.5 }, 2.35, 1)
  near(draggedWest.x2, 1, '拉左边时右边不动')
  near(size(draggedWest).w, 0.8, '宽度跟着指针')

  const draggedSouth = resizeCrop(start, 's', { x: 0.5, y: 0.6 }, 2.35, 1)
  near(draggedSouth.y1, start.y1, '拉下边时上边不动')
  near(realRatio(draggedSouth, 1), 2.35, '比例不变')

  const draggedCorner = resizeCrop(start, 'se', { x: 0.7, y: 0.9 }, 2.35, 1)
  near(draggedCorner.x1, 0, '拉右下角时左上角不动')
  near(draggedCorner.y1, start.y1, '拉右下角时上边不动')
  near(realRatio(draggedCorner, 1), 2.35, '比例不变')
})

test('拉到太小或太大都收在可用的范围内,未知把手原样返回', () => {
  const start = fitCrop(2.35, 1)
  const tiny = resizeCrop(start, 'e', { x: 0.01, y: 0.5 }, 2.35, 1)
  assert.ok(size(tiny).w >= 0.045, '最小宽度保底')
  assert.ok(normalizeCrop(tiny), '不至于缩成一条缝')

  const huge = resizeCrop(start, 'e', { x: 3, y: 0.5 }, 2.35, 1)
  near(size(huge).w, 1, '超出图片就停在最大值')
  near(realRatio(huge, 1), 2.35, '比例不变')

  assert.deepEqual(resizeCrop(start, 'move', { x: 0.9, y: 0.1 }, 2.35, 1), start)
})
