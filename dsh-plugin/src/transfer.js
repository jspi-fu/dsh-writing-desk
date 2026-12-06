export const DATA_COLLECTIONS = ['items', 'capsules', 'works', 'people', 'angles', 'skills', 'styles']

const isRow = row => row && typeof row === 'object' && !Array.isArray(row)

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
