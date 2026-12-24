export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Size {
  width: number
  height: number
}

export interface TooltipPlacement {
  left: number
  top: number
  maxHeight: number
}

export interface TooltipInteraction<T> {
  enter(source: string, target: T, delay?: number): void
  leave(source: string, target: T): void
  content(inside: boolean): void
  dismiss(): void
  dispose(): void
}

export interface TooltipController {
  dismiss(): void
  dispose(): void
}

const GAP = 8
const MAX_WIDTH = 320
const FOCUSABLE = 'button,a[href],input,textarea,select,[tabindex],[role="button"]'
const OBSERVED_ATTRIBUTES = ['data-tooltip', 'aria-label', 'tabindex', 'role']

let tooltipSequence = 0

const normalize = (text: string | null | undefined) => String(text ?? '').replace(/\s+/g, ' ').trim()

export function tooltipPosition(anchor: Box, size: Size, bounds: Box): TooltipPlacement {
  const left = Math.max(bounds.left + GAP, Math.min((anchor.left + anchor.right - size.width) / 2, bounds.right - size.width - GAP))
  const above = anchor.top - bounds.top - GAP
  const below = bounds.bottom - anchor.bottom - GAP
  const top = above >= size.height || above > below ? anchor.top - size.height - GAP : anchor.bottom + GAP
  return {
    left,
    top: Math.max(bounds.top + GAP, Math.min(top, bounds.bottom - size.height - GAP)),
    maxHeight: Math.max(0, Math.max(above, below) - GAP),
  }
}

export function createTooltipInteraction<T>(change: (target: T | null) => void): TooltipInteraction<T> {
  const sources = new Map<string, T>()
  const dismissed = new Set<T>()
  let shown: T | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let overContent = false
  let disposed = false
  const show = (target: T | null) => {
    if (shown === target) return
    shown = target
    change(target)
  }
  const update = (delay: number) => {
    clearTimeout(timer)
    const target = [...sources.values()].reverse().find(value => !dismissed.has(value)) ?? null
    if (target === shown || (target === null && overContent)) return
    timer = setTimeout(() => {
      if (!disposed) show(target)
    }, delay)
  }
  return {
    enter(source, target, delay = 450) {
      if (disposed || sources.get(source) === target) return
      sources.delete(source)
      sources.set(source, target)
      update(delay)
    },
    leave(source, target) {
      if (sources.get(source) !== target) return
      sources.delete(source)
      if (![...sources.values()].includes(target)) dismissed.delete(target)
      update(140)
    },
    content(inside) {
      overContent = inside
      update(140)
    },
    dismiss() {
      clearTimeout(timer)
      for (const target of sources.values()) dismissed.add(target)
      overContent = false
      show(null)
    },
    dispose() {
      disposed = true
      clearTimeout(timer)
      sources.clear()
      dismissed.clear()
      show(null)
    },
  }
}

export function tooltipDescriptionIds(existing: string | null, tooltipId: string, name: string, text: string): string {
  const ids = (existing ?? '').split(/\s+/).filter(id => id && id !== tooltipId)
  if (normalize(name) !== normalize(text)) ids.push(tooltipId)
  return ids.join(' ')
}

interface Entry {
  trigger: Element
  tip: HTMLDivElement
  owners: Set<Element>
}

export function attachTooltips(root: HTMLElement, layer: HTMLElement): TooltipController {
  const doc = root.ownerDocument
  const win = doc.defaultView
  if (!win) return { dismiss: () => {}, dispose: () => {} }
  const entries = new Map<Element, Entry>()
  let active: Entry | null = null

  const bounds = (): Box => {
    const viewport = win.visualViewport
    const left = viewport?.offsetLeft ?? 0
    const top = viewport?.offsetTop ?? 0
    return {
      left,
      top,
      right: left + (viewport?.width ?? win.innerWidth),
      bottom: top + (viewport?.height ?? win.innerHeight),
    }
  }

  const place = () => {
    if (!active) return
    if (!root.contains(active.trigger)) return interaction.dismiss()
    const { tip, trigger } = active
    const box = bounds()
    tip.style.maxWidth = `${Math.max(0, Math.min(MAX_WIDTH, box.right - box.left - 24))}px`
    tip.style.maxHeight = `${Math.max(0, box.bottom - box.top - 16)}px`
    const anchor = trigger.getBoundingClientRect()
    const placement = tooltipPosition(anchor, tip.getBoundingClientRect(), box)
    tip.style.maxHeight = `${placement.maxHeight}px`
    const measured = tooltipPosition(anchor, tip.getBoundingClientRect(), box)
    tip.style.left = `${measured.left}px`
    tip.style.top = `${measured.top}px`
  }

  const interaction = createTooltipInteraction<Element>(trigger => {
    if (active) active.tip.hidden = true
    active = trigger ? entries.get(trigger) ?? null : null
    if (active) {
      active.tip.hidden = false
      place()
    }
  })

  const clearDescriptions = (entry: Entry) => {
    for (const owner of entry.owners) {
      const ids = tooltipDescriptionIds(owner.getAttribute('aria-describedby'), entry.tip.id, '', '')
      if (ids) owner.setAttribute('aria-describedby', ids)
      else owner.removeAttribute('aria-describedby')
    }
    entry.owners.clear()
  }

  const remove = (trigger: Element, entry: Entry) => {
    if (active === entry) interaction.dismiss()
    clearDescriptions(entry)
    entry.tip.remove()
    entries.delete(trigger)
  }

  const sync = () => {
    for (const [trigger, entry] of entries) {
      if (!root.contains(trigger) || !normalize(trigger.getAttribute('data-tooltip'))) remove(trigger, entry)
      else clearDescriptions(entry)
    }
    for (const trigger of root.querySelectorAll('[data-tooltip]')) {
      const text = trigger.getAttribute('data-tooltip') ?? ''
      if (!normalize(text)) continue
      let entry = entries.get(trigger)
      if (!entry) {
        const tip = doc.createElement('div')
        tip.id = `md-tooltip-${++tooltipSequence}`
        tip.className = 'md-tooltip'
        tip.setAttribute('role', 'tooltip')
        tip.hidden = true
        layer.append(tip)
        entry = { trigger, tip, owners: new Set() }
        entries.set(trigger, entry)
      }
      if (entry.tip.textContent !== text) entry.tip.textContent = text
      const owner = trigger.matches(FOCUSABLE) ? trigger : trigger.closest(FOCUSABLE)
      if (!owner || !root.contains(owner)) continue
      const name = owner.getAttribute('aria-label') ?? owner.textContent ?? ''
      if (normalize(name) === normalize(text)) continue
      if (owner !== trigger && owner.hasAttribute('data-tooltip')) continue
      owner.setAttribute('aria-describedby', tooltipDescriptionIds(owner.getAttribute('aria-describedby'), entry.tip.id, name, text))
      entry.owners.add(owner)
    }
    place()
  }

  const triggerOf = (target: EventTarget | null): Element | null => {
    const node = target as Element | null
    const trigger = node?.closest?.('[data-tooltip]')
    if (trigger && root.contains(trigger) && entries.has(trigger)) return trigger
    return null
  }

  let pointerTrigger: Element | null = null
  const leavePointer = () => {
    if (pointerTrigger) interaction.leave('pointer', pointerTrigger)
    pointerTrigger = null
  }

  const pointerOver = (event: Event) => {
    const pointer = event as PointerEvent
    if (pointer.pointerType === 'touch') return
    if (active?.tip.contains(pointer.target as Node)) return interaction.content(true)
    const trigger = triggerOf(pointer.target)
    if (trigger === pointerTrigger) return
    leavePointer()
    if (!trigger) return
    pointerTrigger = trigger
    interaction.enter('pointer', trigger)
  }

  const pointerOut = (event: Event) => {
    const pointer = event as PointerEvent
    const related = pointer.relatedTarget as Node | null
    if (active?.tip.contains(pointer.target as Node)) interaction.content(false)
    if (pointerTrigger && !pointerTrigger.contains(related)) leavePointer()
  }

  let focusedTrigger: Element | null = null
  const focusOut = () => {
    if (focusedTrigger) interaction.leave('focus', focusedTrigger)
    focusedTrigger = null
  }

  const focusIn = (event: Event) => {
    focusOut()
    const target = event.target as Element | null
    if (!target) return
    const trigger = entries.has(target) ? target : [...entries.keys()].find(node => node.closest(FOCUSABLE) === target)
    if (!trigger) return
    focusedTrigger = trigger
    interaction.enter('focus', trigger, 0)
  }

  const escape = (event: Event) => {
    const key = event as KeyboardEvent
    if (key.key !== 'Escape' || !active) return
    key.preventDefault()
    interaction.dismiss()
  }

  const dismiss = () => interaction.dismiss()

  const listeners: Array<[EventTarget, string, EventListener]> = [
    [doc, 'pointerover', pointerOver],
    [doc, 'pointerout', pointerOut],
    [doc, 'focusin', focusIn],
    [doc, 'focusout', focusOut],
    [doc, 'pointerdown', dismiss],
    [doc, 'keydown', escape],
    [win, 'scroll', place],
    [win, 'resize', place],
    [win, 'blur', dismiss],
  ]
  if (win.visualViewport) listeners.push([win.visualViewport, 'resize', place], [win.visualViewport, 'scroll', place])
  for (const [target, event, handler] of listeners) target.addEventListener(event, handler, true)

  const observer = new win.MutationObserver(sync)
  sync()
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: OBSERVED_ATTRIBUTES })

  return {
    dismiss,
    dispose() {
      observer.disconnect()
      interaction.dispose()
      for (const [target, event, handler] of listeners) target.removeEventListener(event, handler, true)
      for (const [trigger, entry] of entries) remove(trigger, entry)
    },
  }
}
