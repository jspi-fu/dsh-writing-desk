export function railOrder(entries, now = new Date()) {
  const whenOf = (entry) => {
    if (entry.type === 'capsule') {
      const times = (entry.members ?? []).map(member => Date.parse(member.scheduledAt ?? '')).filter(Number.isFinite)
      return times.length ? Math.min(...times) : Number.POSITIVE_INFINITY
    }
    const at = Date.parse(entry.item?.scheduledAt ?? '')
    return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY
  }
  const madeOf = (entry) => {
    const at = Date.parse(entry.at ?? '')
    return Number.isFinite(at) ? at : 0
  }
  const weekStart = new Date(now)
  weekStart.setHours(0, 0, 0, 0)
  const weekday = weekStart.getDay()
  weekStart.setDate(weekStart.getDate() + (weekday === 0 ? -6 : 1 - weekday))
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 7)

  const rows = entries.map(entry => ({ entry, when: whenOf(entry), made: madeOf(entry) }))
  const scheduled = rows.filter(row => row.when !== Number.POSITIVE_INFINITY).sort((a, b) => a.when - b.when || b.made - a.made)
  const week = scheduled.filter(row => row.when >= weekStart.getTime() && row.when < weekEnd.getTime())
  const later = scheduled.filter(row => row.when < weekStart.getTime() || row.when >= weekEnd.getTime())
  const unscheduled = rows.filter(row => row.when === Number.POSITIVE_INFINITY).sort((a, b) => b.made - a.made)
  return {
    list: [...week, ...later, ...unscheduled].map(row => row.entry),
    cuts: [week.length, week.length + later.length],
  }
}
