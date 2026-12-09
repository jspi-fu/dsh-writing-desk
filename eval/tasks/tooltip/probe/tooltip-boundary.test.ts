import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTooltipInteraction, tooltipDescriptionIds, tooltipPosition } from '../src/lib/tooltip'

afterEach(() => {
  vi.useRealTimers()
})

describe('tooltipPosition boundary', () => {
  it('places the panel below the anchor when there is no room above', () => {
    const bounds = { left: 0, top: 0, right: 400, bottom: 700 }
    const size = { width: 200, height: 80 }
    const anchor = { left: 180, right: 220, top: 6, bottom: 28 }
    const position = tooltipPosition(anchor, size, bounds)
    expect(position.top).toBeGreaterThanOrEqual(anchor.bottom)
    expect(position.top + size.height).toBeLessThanOrEqual(bounds.bottom)
    expect(position.maxHeight).toBeGreaterThan(0)
  })

  it('keeps the panel horizontally inside the available bounds', () => {
    const bounds = { left: 0, top: 0, right: 360, bottom: 600 }
    const size = { width: 200, height: 100 }
    const anchor = { left: 340, right: 356, top: 200, bottom: 230 }
    const position = tooltipPosition(anchor, size, bounds)
    expect(position.left).toBeGreaterThanOrEqual(bounds.left)
    expect(position.left + size.width).toBeLessThanOrEqual(bounds.right)
    expect(position.top).toBeGreaterThanOrEqual(bounds.top)
    expect(position.top + size.height).toBeLessThanOrEqual(bounds.bottom)
  })
})

describe('tooltipDescriptionIds boundary', () => {
  it('keeps an authored id list without repeating the tooltip id', () => {
    expect(tooltipDescriptionIds(' a  b ', 'tip', '名字', '提示')).toBe('a b tip')
    expect(tooltipDescriptionIds('tip', 'tip', '不同', '文本')).toBe('tip')
    expect(tooltipDescriptionIds(null, 'tip', '设置', '设置')).toBe('')
    expect(tooltipDescriptionIds('', 'tip', '设置', '设置')).toBe('')
  })
})

describe('createTooltipInteraction boundary', () => {
  it('ignores a leave from a source that never entered', () => {
    vi.useFakeTimers()
    const changes: Array<string | null> = []
    const state = createTooltipInteraction<string>(target => changes.push(target))
    state.enter('pointer', 'alpha')
    state.leave('focus', 'alpha')
    vi.advanceTimersByTime(449)
    expect(changes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(changes).toEqual(['alpha'])
    state.dispose()
  })

  it('does not restart the delay when the same source re-enters', () => {
    vi.useFakeTimers()
    const changes: Array<string | null> = []
    const state = createTooltipInteraction<string>(target => changes.push(target))
    state.enter('pointer', 'beta')
    vi.advanceTimersByTime(300)
    state.enter('pointer', 'beta')
    vi.advanceTimersByTime(149)
    expect(changes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(changes).toEqual(['beta'])
    state.dispose()
  })

  it('cancels pending work after dispose', () => {
    vi.useFakeTimers()
    const changes: Array<string | null> = []
    const state = createTooltipInteraction<unknown>(target => changes.push(target as string | null))
    state.enter('pointer', 'gamma')
    state.dispose()
    vi.advanceTimersByTime(1000)
    state.enter('focus', 'gamma', 0)
    vi.advanceTimersByTime(0)
    expect(changes).toEqual([])
  })
})
