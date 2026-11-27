/** 统一排期默认时段:今天 20:00 还没过就今天,否则明天 09:00。 */
export function nextSlot(now = new Date(), day = null) {
  const target = day ? new Date(day) : new Date(now)
  target.setHours(20, 0, 0, 0)
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1)
    target.setHours(9, 0, 0, 0)
  }
  return target
}

export function tonightTwenty(now = new Date()) {
  const target = new Date(now)
  target.setHours(20, 0, 0, 0)
  return target
}

export function tomorrowNine(now = new Date()) {
  const target = new Date(now)
  target.setDate(target.getDate() + 1)
  target.setHours(9, 0, 0, 0)
  return target
}
