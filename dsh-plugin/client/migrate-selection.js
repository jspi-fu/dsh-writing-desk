
export const MIGRATE_GROUPS = {
  items: ['items'],
  schedule: ['schedule'],
  taxonomy: ['angles', 'people'],
  styles: ['styles'],
}

const COLLECTIONS = ['items', 'schedule', 'angles', 'people', 'styles']

/**
 * @param {Record<string, Array<{key: string, sample?: boolean}>|null|undefined>} rows - 每组的逐条清单；null 表示 Host 没给。
 * @param {boolean} includeSamples - 是否把示例行算进来。
 */
export function initialMigrateState(rows = {}, includeSamples = false) {
  const state = { enabled: {}, picked: {}, known: {}, totals: {} }
  for (const group of Object.keys(MIGRATE_GROUPS)) state.enabled[group] = true
  for (const name of COLLECTIONS) {
    const list = Array.isArray(rows[name]) ? rows[name].filter(row => includeSamples || !row?.sample) : null
    state.known[name] = Boolean(list)
    state.totals[name] = list ? list.length : 0
    state.picked[name] = new Set((list ?? []).map(row => row.key))
  }
  return state
}

export function groupCount(state, group) {
  const names = MIGRATE_GROUPS[group] ?? [group]
  if (!names.every(name => state.known[name])) return null
  return names.reduce((sum, name) => sum + state.picked[name].size, 0)
}

export function isGroupOn(state, group) {
  if (!state.enabled[group]) return false
  const names = MIGRATE_GROUPS[group] ?? [group]
  return names.some(name => !state.known[name] || state.picked[name].size > 0) || names.every(name => state.totals[name] === 0)
}

export function toggleGroup(state, group, rows = {}, includeSamples = false) {
  const on = !isGroupOn(state, group)
  const enabled = { ...state.enabled, [group]: on }
  if (group === 'taxonomy') { enabled.angles = on; enabled.people = on }
  if (group === 'items' && !on) enabled.schedule = false
  const picked = { ...state.picked }
  for (const name of MIGRATE_GROUPS[group] ?? [group]) {
    const list = Array.isArray(rows[name]) ? rows[name].filter(row => includeSamples || !row?.sample) : []
    picked[name] = new Set(on ? list.map(row => row.key) : [])
  }
  if (group === 'items' && !on) picked.schedule = new Set()
  return { ...state, enabled, picked }
}

export function toggleIdeasSection(state, rows = {}, includeSamples = false) {
  const on = !isGroupOn(state, 'items')
  const next = toggleGroup(state, 'items', rows, includeSamples)
  if (on) {
    next.enabled = { ...next.enabled, schedule: true }
    const list = Array.isArray(rows.schedule) ? rows.schedule.filter(row => includeSamples || !row?.sample) : []
    next.picked = { ...next.picked, schedule: new Set(list.map(row => row.key)) }
  }
  return next
}

export function toggleEntry(state, collection, key) {
  const next = new Set(state.picked[collection] ?? [])
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return { ...state, picked: { ...state.picked, [collection]: next } }
}

export function migrateSelectionPayload(state) {
  const selection = {}
  for (const group of Object.keys(MIGRATE_GROUPS)) selection[group] = isGroupOn(state, group)
  selection.angles = isGroupOn(state, 'taxonomy')
  selection.people = selection.angles
  selection.schedule = selection.schedule && selection.items
  const selectionIds = {}
  for (const name of COLLECTIONS) {
    if (state.known[name]) selectionIds[name] = [...state.picked[name]]
  }
  return { selection, selectionIds }
}
