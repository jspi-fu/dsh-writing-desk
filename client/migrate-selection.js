// 迁移勾选的纯逻辑：分组开关与逐条勾选分开，Host 没给出逐条清单时退化为整组开关。
// 抽成无 React 的模块，便于单元测试「点一下到底有没有变」。

/** UI 上的四个分组 → 它们各自影响的集合。Angle 与 Reader 合并成一组，服务端仍按两个字段收。 */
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

/** 组内可勾的条数；Host 没给清单时返回 null。 */
export function groupCount(state, group) {
  const names = MIGRATE_GROUPS[group] ?? [group]
  if (!names.every(name => state.known[name])) return null
  return names.reduce((sum, name) => sum + state.picked[name].size, 0)
}

/**
 * 整组是否生效。看的是用户开关，而不是组内条数——空组也必须能勾选/取消，
 * 否则 0 条时勾选框永远是灰的，看着像坏了。只有「原本有条目、被逐条勾光」
 * 才自动显示为关，避免全清后整组还亮着。
 */
export function isGroupOn(state, group) {
  if (!state.enabled[group]) return false
  const names = MIGRATE_GROUPS[group] ?? [group]
  for (const name of names) {
    if (state.known[name] && state.totals[name] > 0 && state.picked[name].size === 0) return false
  }
  return true
}

/** 点整组标题：关掉就清空组内勾选，打开就恢复成全部可见条目。 */
export function toggleGroup(state, group, rows = {}, includeSamples = false) {
  const on = !state.enabled[group]
  const enabled = { ...state.enabled, [group]: on }
  if (group === 'taxonomy') { enabled.angles = on; enabled.people = on }
  // 灵感和排期是一体的：不搬灵感，排期就没有落点
  if (group === 'items' && !on) enabled.schedule = false
  const picked = { ...state.picked }
  for (const name of MIGRATE_GROUPS[group] ?? [group]) {
    const list = Array.isArray(rows[name]) ? rows[name].filter(row => includeSamples || !row?.sample) : []
    picked[name] = new Set(on ? list.map(row => row.key) : [])
  }
  if (group === 'items' && !on) picked.schedule = new Set()
  return { ...state, enabled, picked }
}

/** 灵感与排期在 UI 上是一节：整节开关同时控制两者。 */
export function toggleIdeasSection(state, rows = {}, includeSamples = false) {
  const on = !state.enabled.items
  const next = toggleGroup(state, 'items', rows, includeSamples)
  if (on) {
    next.enabled = { ...next.enabled, schedule: true }
    const list = Array.isArray(rows.schedule) ? rows.schedule.filter(row => includeSamples || !row?.sample) : []
    next.picked = { ...next.picked, schedule: new Set(list.map(row => row.key)) }
  }
  return next
}

/** 点单条内容。 */
export function toggleEntry(state, collection, key) {
  const next = new Set(state.picked[collection] ?? [])
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return { ...state, picked: { ...state.picked, [collection]: next } }
}

/** 传给 Host 的勾选：整组开关 + 逐条下标（清单未知时不发，交给服务端按组全搬）。 */
export function migrateSelectionPayload(state) {
  const selection = {}
  for (const group of Object.keys(MIGRATE_GROUPS)) selection[group] = isGroupOn(state, group)
  // 角度与读者在 UI 上是一组，服务端仍是两个字段
  selection.angles = isGroupOn(state, 'taxonomy')
  selection.people = selection.angles
  // 排期挂在灵感上：不搬灵感时排期也没有落点
  selection.schedule = selection.schedule && selection.items
  const selectionIds = {}
  for (const name of COLLECTIONS) {
    if (state.known[name]) selectionIds[name] = [...state.picked[name]]
  }
  return { selection, selectionIds }
}
