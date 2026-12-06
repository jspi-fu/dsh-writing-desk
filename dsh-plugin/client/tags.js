
export function tagShelf(items) {
  const counts = new Map()
  for (const item of items) {
    for (const tag of item.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}

export function entryTagShelf(entries) {
  const counts = new Map()
  for (const entry of entries) {
    const tags = new Set(entry.type === 'capsule'
      ? (entry.members ?? []).flatMap(item => item.tags ?? [])
      : (entry.item?.tags ?? []))
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}
