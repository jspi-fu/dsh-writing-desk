import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTooltipInteraction, tooltipDescriptionIds, tooltipPosition } from '../src/lib/tooltip'

const srcRoot = new URL('../src/', import.meta.url)

const sourceOf = (path: string) => readFileSync(new URL(path, srcRoot), 'utf8')

const walk = (dir: URL): URL[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(new URL(`${entry.name}/`, dir)) : [new URL(entry.name, dir)]
  )

function interaction() {
  vi.useFakeTimers()
  const changes: Array<string | null> = []
  const state = createTooltipInteraction<string>(target => changes.push(target))
  return { changes, state, tick: (ms: number) => vi.advanceTimersByTime(ms) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createTooltipInteraction', () => {
  it('waits before opening and does not blink when crossing trigger descendants', () => {
    const { state, changes, tick } = interaction()
    state.enter('pointer', 'title')
    tick(449)
    expect(changes).toEqual([])
    state.enter('pointer', 'title')
    tick(1)
    expect(changes).toEqual(['title'])
    state.dispose()
  })

  it('closes shortly after the pointer leaves even when no other trigger takes over', () => {
    const { state, changes, tick } = interaction()
    state.enter('pointer', 'refresh')
    tick(450)
    expect(changes).toEqual(['refresh'])
    state.leave('pointer', 'refresh')
    tick(139)
    expect(changes).toEqual(['refresh'])
    tick(1)
    expect(changes).toEqual(['refresh', null])
    state.dispose()
  })

  it('opens on keyboard focus immediately and stays after the pointer leaves', () => {
    const { state, changes, tick } = interaction()
    state.enter('pointer', 'remove-cover')
    state.enter('focus', 'remove-cover', 0)
    tick(0)
    state.leave('pointer', 'remove-cover')
    tick(1000)
    expect(changes).toEqual(['remove-cover'])
    state.leave('focus', 'remove-cover')
    tick(140)
    expect(changes).toEqual(['remove-cover', null])
    state.dispose()
  })

  it('stays open while the pointer crosses the gap onto its own content', () => {
    const { state, changes, tick } = interaction()
    state.enter('pointer', 'source')
    tick(450)
    state.leave('pointer', 'source')
    tick(70)
    state.content(true)
    tick(1000)
    expect(changes).toEqual(['source'])
    state.content(false)
    tick(140)
    expect(changes).toEqual(['source', null])
    state.dispose()
  })

  it('dismisses on Escape or click and does not reopen under unchanged focus', () => {
    const { state, changes, tick } = interaction()
    state.enter('focus', 'action', 0)
    state.enter('pointer', 'action')
    tick(450)
    state.dismiss()
    state.enter('pointer', 'action')
    tick(2000)
    expect(changes).toEqual(['action', null])
    state.leave('pointer', 'action')
    state.leave('focus', 'action')
    tick(140)
    state.enter('focus', 'action', 0)
    tick(0)
    expect(changes).toEqual(['action', null, 'action'])
    state.dispose()
  })

  it('switches between triggers without a stale delayed hide', () => {
    const { state, changes, tick } = interaction()
    state.enter('focus', 'first', 0)
    tick(0)
    state.enter('pointer', 'second')
    tick(450)
    state.leave('pointer', 'second')
    tick(140)
    expect(changes).toEqual(['first', 'second', 'first'])
    state.dispose()
  })

  it('cancels pending opening and closing work on dispose', () => {
    const { state, changes, tick } = interaction()
    state.enter('pointer', 'source')
    state.dispose()
    tick(1000)
    state.enter('focus', 'source', 0)
    tick(0)
    expect(changes).toEqual([])
  })
})

describe('tooltipPosition', () => {
  it('flips above and below without covering its anchor', () => {
    const bounds = { left: 0, top: 0, right: 1000, bottom: 600 }
    const size = { width: 240, height: 60 }
    const high = tooltipPosition({ left: 400, right: 500, top: 12, bottom: 40 }, size, bounds)
    expect(high.top).toBe(48)
    const low = tooltipPosition({ left: 400, right: 500, top: 560, bottom: 588 }, size, bounds)
    expect(low.top).toBe(492)
  })

  it('clamps long text inside a narrow side panel', () => {
    const bounds = { left: 0, top: 0, right: 360, bottom: 640 }
    const size = { width: 320, height: 120 }
    for (const anchor of [
      { left: 0, right: 24, top: 100, bottom: 130 },
      { left: 336, right: 360, top: 600, bottom: 630 },
    ]) {
      const position = tooltipPosition(anchor, size, bounds)
      expect(position.left).toBeGreaterThanOrEqual(bounds.left + 8)
      expect(position.left + size.width).toBeLessThanOrEqual(bounds.right - 8)
      expect(position.top).toBeGreaterThanOrEqual(bounds.top + 8)
      expect(position.top + size.height).toBeLessThanOrEqual(bounds.bottom - 8)
      expect(position.maxHeight).toBeGreaterThan(0)
    }
  })
})

describe('tooltipDescriptionIds', () => {
  it('preserves authored ids without repeating the accessible name', () => {
    expect(tooltipDescriptionIds('help', 'tooltip-1', '刷新当前页', '刷新当前页')).toBe('help')
    expect(tooltipDescriptionIds('help tooltip-1', 'tooltip-1', ' 设置 ', '设置')).toBe('help')
    expect(tooltipDescriptionIds('help', 'tooltip-1', '刷新', '刷新当前页')).toBe('help tooltip-1')
    expect(tooltipDescriptionIds('help tooltip-1', 'tooltip-1', '刷新', '刷新当前页')).toBe('help tooltip-1')
    expect(tooltipDescriptionIds('tooltip-1', 'tooltip-1', '设置', '设置')).toBe('')
  })
})

const COMPONENT_TITLE_PROPS = new Set(['PageHeader', 'Section'])

describe('tooltip coverage', () => {
  it('keeps native title bubbles out of the panel and uses data-tooltip instead', () => {
    const files = [...walk(new URL('popup/', srcRoot)), ...walk(new URL('components/', srcRoot))]
      .filter(file => file.pathname.endsWith('.tsx'))
    let triggers = 0
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      triggers += (source.match(/data-tooltip=/g) ?? []).length
      for (const tag of source.split(/<(?=[A-Za-z])/).slice(1)) {
        if (!/(?<![\w-])title=/.test(tag)) continue
        const name = tag.match(/^[A-Za-z][\w.]*/)?.[0] ?? ''
        expect(COMPONENT_TITLE_PROPS.has(name), `${file.pathname} still uses a native title on <${name}>`).toBe(true)
      }
    }
    expect(triggers).toBeGreaterThanOrEqual(10)
  })

  it('mounts a single tooltip layer and paints it with the panel paper tokens', () => {
    expect(sourceOf('popup/AppShell.tsx')).toMatch(/<TooltipLayer \/>/)
    expect(sourceOf('popup/components/ui/TooltipLayer.tsx')).toMatch(/attachTooltips\(document\.body, layer\)/)
    const css = sourceOf('popup/styles/globals.css')
    expect(css).toMatch(/\.md-tooltip \{/)
    expect(css).toMatch(/border: 0\.5px solid hsl\(var\(--border\)\)/)
    expect(css).toMatch(/background: hsl\(var\(--popover\)\)/)
    expect(css).toMatch(/color: hsl\(var\(--popover-foreground\)\)/)
    expect(css).toMatch(/border-radius: 8px/)
    expect(css).toMatch(/pointer-events: none/)
  })
})
