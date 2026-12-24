const MARQUEE_ORIGIN_BLOCKERS = '.md-rail-cell, .md-wallhead, .md-wall-cell, button, a, input, textarea, select'

export function startsMarquee(target) {
  return !target?.closest?.(MARQUEE_ORIGIN_BLOCKERS)
}

export function marqueeRect(start, current) {
  const left = Math.min(start.x, current.x)
  const top = Math.min(start.y, current.y)
  const right = Math.max(start.x, current.x)
  const bottom = Math.max(start.y, current.y)
  return { left, top, right, bottom, width: right - left, height: bottom - top }
}

export function toLocalRect(rect, origin) {
  return {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
  }
}

export function overlapsRect(selection, candidate) {
  return candidate.right > selection.left
    && candidate.left < selection.right
    && candidate.bottom > selection.top
    && candidate.top < selection.bottom
}
