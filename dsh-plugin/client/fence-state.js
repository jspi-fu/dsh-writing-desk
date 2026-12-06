import { StateField } from '@codemirror/state'

export const FENCE = /^\s*```/

function lowerBound(positions, pos) {
  let lo = 0, hi = positions.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (positions[mid] < pos) lo = mid + 1
    else hi = mid
  }
  return lo
}

function scan(doc, from, to, positions) {
  let pos = from
  for (const text of doc.iterRange(from, to)) {
    if (text !== '\n' && FENCE.test(text)) positions.push(pos)
    pos += text.length
  }
}

// Only marker positions survive between transactions. Recheck the entire lines
// touching each edit, including both sides of an inserted or removed newline.
export const fenceIndex = StateField.define({
  create(state) {
    const positions = []
    scan(state.doc, 0, state.doc.length, positions)
    return positions
  },
  update(positions, tr) {
    if (!tr.docChanged) return positions
    const before = tr.startState.doc, after = tr.newDoc
    const next = []
    let cursor = 0, scannedThrough = -1
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      const start = before.lineAt(fromA).from, end = before.lineAt(toA).to
      while (cursor < positions.length && positions[cursor] < start) next.push(tr.changes.mapPos(positions[cursor++]))
      while (cursor < positions.length && positions[cursor] <= end) cursor++
      const from = Math.max(scannedThrough + 1, after.lineAt(fromB).from), to = after.lineAt(toB).to
      if (from <= to) scan(after, from, to, next)
      scannedThrough = to
    })
    while (cursor < positions.length) next.push(tr.changes.mapPos(positions[cursor++]))
    return next
  },
})

export function fenceOpenBefore(state, line, frontmatterEnd = 0) {
  if (line.number <= frontmatterEnd) return false
  const markers = state.field(fenceIndex)
  const ignored = frontmatterEnd ? lowerBound(markers, state.doc.line(frontmatterEnd).to + 1) : 0
  return (lowerBound(markers, line.from) - ignored) % 2 !== 0
}
