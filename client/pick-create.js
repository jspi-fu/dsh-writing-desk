// 「输入即检索、上下键选、回车选或新建」的纯逻辑(ADR 0030)。
// 标签与风格卡共用同一套决定,不碰 React / DOM,node:test 可以直接测。
// 匹配是大小写不敏感的子串:中文天然按字命中,不做拼音也不做模糊。

export const PICK_LIMIT = 6

/** 候选是否命中输入;空串列出全部候选项。exclude 里的名字(已选标签)不再出现。 */
export function matchPick(query, candidates, { nameOf = row => row, exclude = [], limit = PICK_LIMIT } = {}) {
  const q = String(query ?? '').trim().toLowerCase()
  const taken = new Set((exclude ?? []).map(row => String(nameOf(row) ?? row).toLowerCase()))
  const out = []
  for (const row of candidates ?? []) {
    const name = String(nameOf(row) ?? '')
    if (!name || taken.has(name.toLowerCase())) continue
    if (q && !name.toLowerCase().includes(q)) continue
    out.push(row)
    if (out.length >= limit) break
  }
  return out
}

/**
 * 上下键导航:到头回绕。active 为 -1 时向下进第一项、向上进最后一项;
 * 空列表一律 -1(没有可高亮的项)。
 */
export function movePick(active, count, delta) {
  if (!count) return -1
  const from = Number.isInteger(active) && active >= 0 ? active : (delta > 0 ? -1 : 0)
  return (from + delta + count) % count
}

/**
 * 回车/确认的唯一决定入口:有高亮项选它 > 完全同名复用已有项 > 有字就新建 > 空串无事。
 * 「部分命中但没按上下键」走 create,这正是 GitHub 贴标签的手感。
 */
export function pickCommit(query, matched, active, nameOf = row => row) {
  if (Number.isInteger(active) && active >= 0 && active < matched.length) {
    return { kind: 'pick', item: matched[active], name: String(nameOf(matched[active]) ?? '') }
  }
  const raw = String(query ?? '').trim()
  if (!raw) return { kind: 'none', name: '' }
  const exact = matched.find(row => String(nameOf(row) ?? '').toLowerCase() === raw.toLowerCase())
  if (exact) return { kind: 'reuse', item: exact, name: String(nameOf(exact) ?? '') }
  return { kind: 'create', name: raw }
}

/** 底部弱提示:与 pickCommit 的决定一致,不会出现「提示新建、回车却复用」的错位。 */
export function pickHint(decision, hasMatches) {
  if (decision.kind === 'none') return null
  if (decision.kind === 'pick') return { kind: 'choose', name: decision.name }
  if (decision.kind === 'reuse') return { kind: 'reuse', name: decision.name }
  return hasMatches ? { kind: 'create', name: decision.name } : { kind: 'create-only', name: decision.name }
}
