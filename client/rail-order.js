// 缩略图那排分三段:本周 / 其余已排期 / 未排期。
// 本周按本地自然周(周一到下周一)计算;已排期按时间从早到晚,未排期按创建时间倒序。
// 零依赖,跟 tags.js 一样可以直接在 node 里测;entries 是灵感墙攒出来的那种行。
export function railOrder(entries, now = new Date()) {
  const whenOf = (entry) => {
    if (entry.type === 'capsule') {
      // 胶囊自己不上日历,按它最早的那个成员算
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
  // cuts 是「本周结束」和「已排期结束」的两个分界;空分组由界面自行省略。
  return {
    list: [...week, ...later, ...unscheduled].map(row => row.entry),
    cuts: [week.length, week.length + later.length],
  }
}
