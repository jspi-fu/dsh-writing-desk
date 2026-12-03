// 封面取景:两种真实比例各有自己的一块取景框(crops,0~1 归一化矩形),
// 框始终锁在自己的比例上——滑块只改位置与大小,形状不变。发布侧适配器按同一份
// 矩形裁图(扩展是独立包,用不到这里的函数,那边只认矩形本身)。
// 公众号图文封面只有两个真实比例:2.35:1 头图与 1:1 转发卡片。

/** 封面比例:key 与适配器回填的表单字段一一对应。 */
export const COVER_RATIOS = [
  { key: 'head', ratio: 2.35, field: 'cdn_235_1_url0', label: '2.35:1（看一看）' },
  { key: 'card', ratio: 1, field: 'cdn_1_1_url0', label: '1:1（转发卡片）' },
]

const MIN_SIDE = 0.02

const clamp = (min, max, value) => Math.min(max, Math.max(min, value))

const aspectOf = value => (Number.isFinite(value) && value > 0 ? value : 1)

/** 把任意输入规整成合法矩形(两端排序、夹在 0~1、留一点最小面积);不合法返回 null。 */
export function normalizeCrop(value) {
  if (!value || typeof value !== 'object') return null
  const nums = ['x1', 'y1', 'x2', 'y2'].map(key => value[key])
  if (!nums.every(num => Number.isFinite(num))) return null
  const [ax, ay, bx, by] = nums
  const x1 = clamp(0, 1, Math.min(ax, bx))
  const y1 = clamp(0, 1, Math.min(ay, by))
  const x2 = clamp(0, 1, Math.max(ax, bx))
  const y2 = clamp(0, 1, Math.max(ay, by))
  if (x2 - x1 < MIN_SIDE || y2 - y1 < MIN_SIDE) return null
  return { x1, y1, x2, y2 }
}

/** 每种比例各一块框:缺一块或有一块不合法就整体当没有(退回默认取景)。 */
export function normalizeCrops(value) {
  if (!value || typeof value !== 'object') return null
  const crops = {}
  for (const { key } of COVER_RATIOS) {
    const rect = normalizeCrop(value[key])
    if (!rect) return null
    crops[key] = rect
  }
  return crops
}

/** 框的尺寸范围:宽以图片宽度为单位,高按图片真实比例换算(unit = 高/宽)。 */
function sizeRange(ratio, imageAspect) {
  const unit = imageAspect / ratio
  const maxW = Math.min(1, ratio / imageAspect)
  const minW = Math.min(maxW, Math.max(MIN_SIDE, (MIN_SIDE * ratio) / imageAspect))
  return { unit, maxW, minW }
}

export const centerOf = crop => ({ x: (crop.x1 + crop.x2) / 2, y: (crop.y1 + crop.y2) / 2 })

/** 按中心与宽摆一块锁定比例的框;越出图片的部分靠夹中心贴边。 */
export function cropAt(cx, cy, width, ratio, imageAspect) {
  const aspect = aspectOf(imageAspect)
  const { unit, maxW, minW } = sizeRange(ratio, aspect)
  const w = clamp(minW, maxW, width)
  const h = w * unit
  const x = clamp(w / 2, 1 - w / 2, cx)
  const y = clamp(h / 2, 1 - h / 2, cy)
  return { x1: x - w / 2, y1: y - h / 2, x2: x + w / 2, y2: y + h / 2 }
}

/** 默认取景:整图里最大的居中框。 */
export function fitCrop(ratio, imageAspect) {
  const aspect = aspectOf(imageAspect)
  return cropAt(0.5, 0.5, sizeRange(ratio, aspect).maxW, ratio, aspect)
}

/** 整体位移(归一化位移量):框挪到边上就贴住,不缩不变形。 */
export function shiftCrop(crop, dx, dy, ratio, imageAspect) {
  const center = centerOf(crop)
  return cropAt(center.x + dx, center.y + dy, crop.x2 - crop.x1, ratio, imageAspect)
}

const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

/** 八个把手:拉到哪儿,对面那条边/角就钉在哪儿,比例保持不变。 */
export function resizeCrop(crop, handle, point, ratio, imageAspect) {
  if (!HANDLES.includes(handle)) return crop
  const aspect = aspectOf(imageAspect)
  const { unit, maxW, minW } = sizeRange(ratio, aspect)
  const center = centerOf(crop)
  const widths = []
  if (handle.includes('e')) widths.push(point.x - crop.x1)
  if (handle.includes('w')) widths.push(crop.x2 - point.x)
  if (handle.includes('s')) widths.push((point.y - crop.y1) / unit)
  if (handle.includes('n')) widths.push((crop.y2 - point.y) / unit)
  const w = clamp(minW, maxW, Math.max(...widths))
  const h = w * unit
  const cx = handle.includes('e') ? crop.x1 + w / 2 : handle.includes('w') ? crop.x2 - w / 2 : center.x
  const cy = handle.includes('s') ? crop.y1 + h / 2 : handle.includes('n') ? crop.y2 - h / 2 : center.y
  return cropAt(cx, cy, w, ratio, aspect)
}
