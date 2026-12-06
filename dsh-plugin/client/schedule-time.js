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
