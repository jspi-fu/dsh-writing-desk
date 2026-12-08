export function tooltipPosition(anchor, size, bounds) {
  const gap = 8
  const left = Math.max(bounds.left + gap, Math.min((anchor.left + anchor.right - size.width) / 2, bounds.right - size.width - gap))
  const above = anchor.top - bounds.top - gap
  const below = bounds.bottom - anchor.bottom - gap
  const up = above >= size.height || above > below
  const top = up ? anchor.top - size.height - gap : anchor.bottom + gap
  return {
    left,
    top: Math.max(bounds.top + gap, Math.min(top, bounds.bottom - size.height - gap)),
    maxHeight: Math.max(0, Math.max(above, below) - gap),
  }
}

export function createTooltipInteraction(change) {
  const sources = new Map()
  const dismissed = new Set()
  let shown = null
  let timer
  let overContent = false
  let disposed = false
  const show = target => {
    if (shown === target) return
    shown = target
    change(target)
  }
  const update = (delay) => {
    clearTimeout(timer)
    const target = [...sources.values()].reverse().find(value => !dismissed.has(value)) ?? null
    if (target === shown || (!target && overContent)) return
    timer = setTimeout(() => { if (!disposed) show(target) }, delay)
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

let tooltipSequence = 0
const normalize = text => String(text ?? '').replace(/\s+/g, ' ').trim()

export function tooltipDescriptionIds(existing, tooltipId, name, text) {
  const ids = (existing ?? '').split(/\s+/).filter(id => id && id !== tooltipId)
  if (normalize(name) !== normalize(text)) ids.push(tooltipId)
  return ids.join(' ')
}

const FOCUSABLE = 'button,a[href],input,textarea,select,[tabindex],[role="button"]'

export function attachTooltips(root, layer, onOpenChange = () => {}) {
  const doc = root.ownerDocument
  const win = doc.defaultView
  const entries = new Map()
  const supportsPopover = 'popover' in win.HTMLElement.prototype
  const supportsInterest = 'interestForElement' in win.HTMLButtonElement.prototype
  let active = null
  const bounds = () => {
    const viewport = win.visualViewport
    const left = viewport?.offsetLeft ?? 0
    const top = viewport?.offsetTop ?? 0
    const visible = { left, top, right: left + (viewport?.width ?? win.innerWidth), bottom: top + (viewport?.height ?? win.innerHeight) }
    if (supportsPopover) return visible
    const rect = root.getBoundingClientRect()
    return { left: Math.max(left, rect.left), top: Math.max(top, rect.top), right: Math.min(visible.right, rect.right), bottom: Math.min(visible.bottom, rect.bottom) }
  }
  const place = () => {
    if (!active) return
    if (!root.contains(active.trigger)) return interaction.dismiss()
    const { tip, trigger } = active
    const box = bounds()
    tip.style.maxWidth = `${Math.max(0, Math.min(360, box.right - box.left - 16))}px`
    tip.style.maxHeight = `${Math.max(0, box.bottom - box.top - 16)}px`
    const anchor = trigger.getBoundingClientRect()
    const position = tooltipPosition(anchor, tip.getBoundingClientRect(), box)
    tip.style.maxHeight = `${position.maxHeight}px`
    const measured = tooltipPosition(anchor, tip.getBoundingClientRect(), box)
    const origin = supportsPopover ? { left: 0, top: 0 } : root.getBoundingClientRect()
    tip.style.left = `${measured.left - origin.left}px`
    tip.style.top = `${measured.top - origin.top}px`
  }
  const interaction = createTooltipInteraction(trigger => {
    if (active) {
      if (supportsPopover && active.tip.matches(':popover-open')) active.tip.hidePopover()
      active.tip.hidden = true
    }
    active = trigger ? entries.get(trigger) : null
    if (active) {
      active.tip.hidden = false
      if (supportsPopover) active.tip.showPopover({ source: trigger })
      place()
    }
    onOpenChange(Boolean(active))
  })
  const clearDescriptions = entry => {
    for (const owner of entry.owners) {
      const ids = tooltipDescriptionIds(owner.getAttribute('aria-describedby'), entry.tip.id, '', '')
      if (ids) owner.setAttribute('aria-describedby', ids)
      else owner.removeAttribute('aria-describedby')
    }
    entry.owners.clear()
  }
  const remove = (trigger, entry) => {
    if (active === entry) interaction.dismiss()
    clearDescriptions(entry)
    if (entry.native) trigger.removeAttribute('interestfor')
    entry.tip.remove()
    entries.delete(trigger)
  }
  const sync = () => {
    for (const [trigger, entry] of entries) {
      if (!root.contains(trigger) || !normalize(trigger.dataset.tooltip)) remove(trigger, entry)
      else clearDescriptions(entry)
    }
    for (const trigger of root.querySelectorAll('[data-tooltip]')) {
      const text = trigger.dataset.tooltip
      if (!normalize(text)) continue
      let entry = entries.get(trigger)
      if (!entry) {
        const tip = doc.createElement('div')
        tip.id = `md-tooltip-${++tooltipSequence}`
        tip.className = 'md-tooltip'
        tip.setAttribute('role', 'tooltip')
        tip.hidden = true
        if (supportsPopover) tip.setAttribute('popover', 'hint')
        else tip.classList.add('is-fallback')
        layer.append(tip)
        entry = { trigger, tip, owners: new Set(), native: false }
        entries.set(trigger, entry)
        if (supportsInterest && supportsPopover && trigger.matches('button:not(:disabled),a[href]') && !trigger.hasAttribute('interestfor')) {
          trigger.setAttribute('interestfor', tip.id)
          entry.native = true
        }
      }
      if (entry.tip.textContent !== text) entry.tip.textContent = text
      const owner = trigger.matches(FOCUSABLE) ? trigger : trigger.closest(FOCUSABLE)
      if (!owner || !root.contains(owner)) continue
      const name = owner.getAttribute('aria-label') ?? owner.textContent
      if (normalize(name) === normalize(text)) continue
      if (owner !== trigger && owner.hasAttribute('data-tooltip')) continue
      owner.setAttribute('aria-describedby', tooltipDescriptionIds(owner.getAttribute('aria-describedby'), entry.tip.id, name, text))
      entry.owners.add(owner)
    }
    place()
  }
  const triggerOf = target => {
    const trigger = target?.closest?.('[data-tooltip]')
    if (trigger && root.contains(trigger) && entries.has(trigger)) return trigger
    return null
  }
  let pointerTrigger = null
  const leavePointer = () => {
    if (pointerTrigger) interaction.leave('pointer', pointerTrigger)
    pointerTrigger = null
  }
  const pointerOver = event => {
    if (event.pointerType === 'touch') return
    if (active?.tip.contains(event.target)) return interaction.content(true)
    const trigger = triggerOf(event.target)
    if (trigger === pointerTrigger) return
    leavePointer()
    if (trigger && !entries.get(trigger).native) {
      pointerTrigger = trigger
      interaction.enter('pointer', trigger)
    }
  }
  const pointerOut = event => {
    const related = event.relatedTarget
    if (active?.tip.contains(event.target)) interaction.content(false)
    if (pointerTrigger && !pointerTrigger.contains(related)) leavePointer()
    if (active && active.trigger !== focusedTrigger && !active.trigger.contains(related) && !active.tip.contains(related)) {
      interaction.leave('interest', active.trigger)
    }
  }
  let focusedTrigger = null
  const focusOut = () => {
    if (focusedTrigger) interaction.leave('focus', focusedTrigger)
    focusedTrigger = null
  }
  const focusIn = event => {
    focusOut()
    const target = event.target
    const trigger = entries.has(target) ? target : [...entries.keys()].find(node => node.closest(FOCUSABLE) === target)
    if (!trigger) return
    focusedTrigger = trigger
    interaction.enter('focus', trigger, 0)
  }
  const interest = event => {
    if (!entries.get(event.source)?.native) return
    event.preventDefault()
    interaction.enter('interest', event.source, 0)
  }
  const loseInterest = event => {
    if (!entries.get(event.source)?.native) return
    if (event.cancelable) event.preventDefault()
    if (!event.cancelable) interaction.dismiss()
    interaction.leave('interest', event.source)
  }
  const dismiss = () => interaction.dismiss()
  const toggle = event => {
    if (event.target === active?.tip && event.newState === 'closed') interaction.dismiss()
  }
  const listeners = [[root, 'pointerover', pointerOver], [root, 'pointerout', pointerOut], [layer, 'pointerover', pointerOver], [layer, 'pointerout', pointerOut], [win, 'pointerover', pointerOver], [win, 'pointerout', pointerOut], [root, 'focusin', focusIn], [root, 'focusout', focusOut], [root, 'interest', interest], [root, 'loseinterest', loseInterest], [root, 'pointerdown', dismiss], [layer, 'pointerdown', dismiss], [win, 'pointerdown', dismiss], [root, 'toggle', toggle], [layer, 'toggle', toggle], [win, 'toggle', toggle], [win, 'scroll', place], [win, 'resize', place], [win, 'blur', dismiss], [win.visualViewport, 'resize', place], [win.visualViewport, 'scroll', place]]
  for (const [target, event, handler] of listeners) target?.addEventListener(event, handler, true)
  const observer = new win.MutationObserver(sync)
  sync()
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tooltip', 'aria-label', 'tabindex', 'role'] })
  return {
    dismiss,
    dispose() {
      observer.disconnect()
      interaction.dispose()
      for (const [target, event, handler] of listeners) target?.removeEventListener(event, handler, true)
      for (const [trigger, entry] of entries) remove(trigger, entry)
    },
  }
}
