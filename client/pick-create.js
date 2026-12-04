
export const PICK_LIMIT = 6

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

export function movePick(active, count, delta) {
  if (!count) return -1
  const from = Number.isInteger(active) && active >= 0 ? active : (delta > 0 ? -1 : 0)
  return (from + delta + count) % count
}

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

export function pickHint(decision, hasMatches) {
  if (decision.kind === 'none') return null
  if (decision.kind === 'pick') return { kind: 'choose', name: decision.name }
  if (decision.kind === 'reuse') return { kind: 'reuse', name: decision.name }
  return hasMatches ? { kind: 'create', name: decision.name } : { kind: 'create-only', name: decision.name }
}
