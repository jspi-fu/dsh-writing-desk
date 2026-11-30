// 封面取景(ADR 0026):作者在封面上框选一块区域(crop,0~1 归一化坐标),
// 公众号每个封面比例都在这块区域里取「贴合该比例的最大窗口」并居中——
// 框选决定取景范围,比例决定窗口形状。发布侧 weixin 适配器用同一套算法
// (extension 是独立包,没法 import 这里,那边有逐字对应的实现与相同断言)。
// 公众号图文封面只有两个真实比例:2.35:1 头图与 1:1 转发卡片。

/** 封面比例:key 与适配器回填的表单字段一一对应。 */
export const COVER_RATIOS = [
  { key: 'head', ratio: 2.35, field: 'cdn_235_1_url0', label: '2.35:1（看一看）' },
  { key: 'card', ratio: 1, field: 'cdn_1_1_url0', label: '1:1（转发卡片）' },
]

/** 整张图当框选区域——默认不动时等价于「居中裁」。 */
export const FULL_CROP = { x1: 0, y1: 0, x2: 1, y2: 1 }

const clamp = (min, max, value) => Math.min(max, Math.max(min, value))

/** 把任意输入规整成合法框选(两端排序、夹在 0~1、留一点最小面积);不合法返回 null。 */
export function normalizeCrop(value) {
  if (!value || typeof value !== 'object') return null
  const nums = ['x1', 'y1', 'x2', 'y2'].map(key => value[key])
  if (!nums.every(num => Number.isFinite(num))) return null
  const [ax, ay, bx, by] = nums
  const x1 = clamp(0, 1, Math.min(ax, bx))
  const y1 = clamp(0, 1, Math.min(ay, by))
  const x2 = clamp(0, 1, Math.max(ax, bx))
  const y2 = clamp(0, 1, Math.max(ay, by))
  if (x2 - x1 < 0.02 || y2 - y1 < 0.02) return null
  return { x1, y1, x2, y2 }
}

/**
 * 在框选区域内取贴合目标比例的最大窗口并居中。
 * @param {{x1:number,y1:number,x2:number,y2:number}} crop - 归一化框选。
 * @param {number} ratio - 目标宽高比(宽/高)。
 * @param {number} imageAspect - 图片自身的宽高比(宽/高),用来把归一化坐标换成真实形状。
 * @returns {{x1:number,y1:number,x2:number,y2:number}} 归一化窗口(⊆ 框选区域)。
 */
export function cropWindow(crop, ratio, imageAspect) {
  const box = normalizeCrop(crop) ?? FULL_CROP
  const aspect = Number.isFinite(imageAspect) && imageAspect > 0 ? imageAspect : 1
  const boxW = box.x2 - box.x1
  const boxH = box.y2 - box.y1
  // 以「图片高度」为单位度量:区域宽 = boxW * aspect
  const innerW = boxW * aspect
  const winW = innerW / boxH > ratio ? boxH * ratio : innerW
  const winH = winW / ratio
  const wFrac = winW / aspect
  const cx = (box.x1 + box.x2) / 2
  const cy = (box.y1 + box.y2) / 2
  const x1 = clamp(0, 1 - wFrac, cx - wFrac / 2)
  const y1 = clamp(0, 1 - winH, cy - winH / 2)
  return { x1, y1, x2: x1 + wFrac, y2: y1 + winH }
}
