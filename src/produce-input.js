export function resolveProduceInput(state, input = {}) {
  const direct = Array.isArray(input.itemIds) ? input.itemIds : input.id ? [input.id] : []
  const capsuleIds = Array.isArray(input.capsuleIds) ? input.capsuleIds : []
  const fromCapsules = capsuleIds.flatMap(id => (state.capsules ?? []).find(row => row.id === id)?.itemIds ?? [])
  const known = new Set(state.items.map(row => row.id))
  const sourceIds = [...new Set([...direct, ...fromCapsules])].filter(id => known.has(id))
  if (!sourceIds.length) throw Object.assign(new Error('成稿输入里没有可用的灵感'), { status: 400 })
  return { sourceIds, targetId: sourceIds[0] }
}
