// 本插件的数据导入：只合并内容集合，不动设置与绝对路径。
// 示例数据由每行的 `sample: true` 标记识别，默认不导入。
export const DATA_COLLECTIONS = ['items', 'capsules', 'works', 'people', 'angles', 'skills', 'styles']

const isRow = row => row && typeof row === 'object' && !Array.isArray(row)

/**
 * 把一份导出载荷并入写作台状态。按 id 去重，重复的直接跳过；
 * 胶囊里指向不存在灵感的 itemIds 会被清掉，避免留下悬空引用。
 * @param {object} state - 写作台状态，会被就地修改。
 * @param {object} incoming - {data: {...}} 或直接是集合对象。
 * @param {{includeSamples?: boolean}} [options]
 * @returns {Record<string, number>} 各集合新增的条数。
 */
export function importData(state, incoming, { includeSamples = false } = {}) {
  const data = incoming?.data ?? incoming?.state ?? incoming
  const added = {}
  for (const key of DATA_COLLECTIONS) {
    const rows = Array.isArray(data?.[key]) ? data[key] : []
    const target = Array.isArray(state[key]) ? state[key] : (state[key] = [])
    const ids = new Set(target.filter(isRow).map(row => row.id).filter(Boolean))
    let count = 0
    for (const source of rows) {
      if (!isRow(source)) continue
      if (!includeSamples && source.sample === true) continue
      const id = typeof source.id === 'string' && source.id ? source.id : ''
      if (!id || ids.has(id)) continue
      target.push({ ...source, id })
      ids.add(id)
      count += 1
    }
    added[key] = count
  }
  const itemIds = new Set((Array.isArray(state.items) ? state.items : []).filter(isRow).map(row => row.id))
  for (const capsule of Array.isArray(state.capsules) ? state.capsules : []) {
    if (isRow(capsule) && Array.isArray(capsule.itemIds)) {
      capsule.itemIds = capsule.itemIds.filter(id => itemIds.has(id))
    }
  }
  return added
}
