import assert from 'node:assert/strict'
import test from 'node:test'
import { attachTooltips } from '../client/tooltip.js'

class DomEventTarget {
  listeners = new Map()

  addEventListener(type, callback, capture = false) {
    const listeners = this.listeners.get(type) ?? []
    if (!listeners.some(listener => listener.callback === callback && listener.capture === capture)) listeners.push({ callback, capture })
    this.listeners.set(type, listeners)
  }

  removeEventListener(type, callback, capture = false) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(listener => listener.callback !== callback || listener.capture !== capture))
  }

  get listenerCount() {
    return [...this.listeners.values()].reduce((sum, listeners) => sum + listeners.length, 0)
  }

  dispatch(type, properties = {}) {
    const path = []
    for (let node = this; node; node = node.parentElement) path.push(node)
    const event = {
      type, target: this, relatedTarget: null, cancelable: true, defaultPrevented: false,
      preventDefault() { if (this.cancelable) this.defaultPrevented = true },
      stopPropagation() { this.stopped = true },
      stopImmediatePropagation() { this.stopped = true; this.immediateStopped = true },
      composedPath: () => path,
      ...properties,
    }
    for (const capture of [true, false]) {
      for (const node of capture ? [...path].reverse() : path) {
        event.currentTarget = node
        for (const listener of [...(node.listeners.get(type) ?? [])]) {
          if (listener.capture === capture) listener.callback(event)
          if (event.immediateStopped) break
        }
        if (event.stopped) return event
      }
    }
    return event
  }
}

class DomElement extends DomEventTarget {
  attributes = new Map()
  children = []
  parentElement = null
  style = {}
  hidden = false
  ownText = ''
  popoverOpen = false

  constructor(tagName, ownerDocument) {
    super()
    this.tagName = tagName.toUpperCase()
    this.ownerDocument = ownerDocument
    this.classList = { add: name => { this.className = [this.className, name].filter(Boolean).join(' ') } }
  }

  get id() { return this.getAttribute('id') ?? '' }
  set id(value) { this.setAttribute('id', value) }
  get className() { return this.getAttribute('class') ?? '' }
  set className(value) { this.setAttribute('class', value) }
  get dataset() { return { tooltip: this.getAttribute('data-tooltip') ?? undefined } }
  get textContent() { return this.ownText + this.children.map(child => child.textContent).join('') }
  set textContent(value) {
    for (const child of this.children) child.parentElement = null
    this.children = []
    this.ownText = String(value)
    this.ownerDocument.changed({ type: 'childList', target: this })
  }

  hasAttribute(name) { return this.attributes.has(name) }
  getAttribute(name) { return this.attributes.get(name) ?? null }
  setAttribute(name, value) {
    const next = String(value)
    if (this.attributes.get(name) === next) return
    this.attributes.set(name, next)
    this.ownerDocument.changed({ type: 'attributes', target: this, attributeName: name })
  }

  removeAttribute(name) {
    if (!this.attributes.delete(name)) return
    this.ownerDocument.changed({ type: 'attributes', target: this, attributeName: name })
  }

  append(...nodes) {
    for (const node of nodes) {
      node.remove()
      this.children.push(node)
      node.parentElement = this
      this.ownerDocument.changed({ type: 'childList', target: this })
    }
  }

  remove() {
    const parent = this.parentElement
    if (!parent) return
    parent.children.splice(parent.children.indexOf(this), 1)
    this.parentElement = null
    this.ownerDocument.changed({ type: 'childList', target: parent })
  }

  contains(target) {
    for (let node = target; node; node = node.parentElement) if (node === this) return true
    return false
  }

  matches(selectors) {
    return selectors.split(',').some(selector => {
      if (selector === ':popover-open') return this.popoverOpen
      if (selector === ':focus-visible') return this.ownerDocument.activeElement === this && this.focusVisible !== false
      let remaining = selector.trim()
      if (remaining.includes(':not(:disabled)')) {
        if (this.hasAttribute('disabled')) return false
        remaining = remaining.replace(':not(:disabled)', '')
      }
      const tag = /^[a-z][\w-]*/i.exec(remaining)?.[0]
      if (tag && this.tagName !== tag.toUpperCase()) return false
      if (tag) remaining = remaining.slice(tag.length)
      for (const match of remaining.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
        if (!this.hasAttribute(match[1]) || (match[2] !== undefined && this.getAttribute(match[1]) !== match[2])) return false
      }
      remaining = remaining.replace(/\[[\w-]+(?:="[^"]*")?\]/g, '')
      if (remaining) throw new Error(`Unsupported DOM fixture selector: ${selector}`)
      return true
    })
  }

  closest(selector) {
    for (let node = this; node; node = node.parentElement) if (node.matches(selector)) return node
    return null
  }

  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)])
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null }
  getBoundingClientRect() { return { left: 100, top: 100, right: 340, bottom: 132, width: 240, height: 32 } }
  showPopover() { this.popoverOpen = true }
  hidePopover() { this.popoverOpen = false }
}

function tooltipDom(t, { nativeInterest = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const observers = new Set()
  const doc = {
    activeElement: null,
    changed(record) {
      for (const observer of observers) {
        if (!observer.root?.contains(record.target)) continue
        if (record.type === 'attributes' && !observer.options.attributeFilter.includes(record.attributeName)) continue
        observer.pending = true
      }
    },
    flushMutations() {
      for (let turns = 0; [...observers].some(observer => observer.pending); turns += 1) {
        assert.ok(turns < 20, 'Tooltip mutation synchronization does not settle')
        for (const observer of [...observers]) {
          if (!observer.pending) continue
          observer.pending = false
          observer.callback([])
        }
      }
    },
  }
  class Element extends DomElement {}
  class ButtonElement extends Element {}
  Element.prototype.popover = null
  if (nativeInterest) ButtonElement.prototype.interestForElement = null
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.pending = false }
    observe(root, options) { this.root = root; this.options = options; observers.add(this) }
    disconnect() { observers.delete(this) }
  }
  const win = Object.assign(new DomEventTarget(), {
    HTMLElement: Element, HTMLButtonElement: ButtonElement, MutationObserver,
    innerWidth: 1280, innerHeight: 720, visualViewport: null,
  })
  doc.defaultView = win
  doc.createElement = tag => new (tag === 'button' ? ButtonElement : Element)(tag, doc)
  const element = (tag, attributes = {}, text = '') => {
    const node = doc.createElement(tag)
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
    node.textContent = text
    return node
  }
  const scene = element('main')
  scene.parentElement = win
  const root = element('section')
  const layer = element('div')
  const outside = element('button', {}, 'Host action')
  scene.append(root, outside)
  root.append(layer)
  const openChanges = []
  let controller
  const mount = () => {
    controller = attachTooltips(root, layer, open => openChanges.push(open))
    return controller
  }
  const visible = () => layer.children.filter(tip => !tip.hidden).map(tip => tip.textContent)
  const focus = (next, { visible = true } = {}) => {
    const previous = doc.activeElement
    if (previous === next) return
    next.focusVisible = visible
    doc.activeElement = next
    previous?.dispatch('focusout', { relatedTarget: next })
    next?.dispatch('focusin', { relatedTarget: previous })
  }
  const tipFor = trigger => layer.children.find(tip => tip.id === trigger.getAttribute('interestfor'))
  t.after(() => controller?.dispose())
  return { doc, win, root, layer, outside, element, mount, focus, visible, tipFor, openChanges, observers, tick: ms => t.mock.timers.tick(ms) }
}

test('attachTooltips never treats a card descendant action as the whole-card focus hint', t => {
  const dom = tooltipDom(t)
  const card = dom.element('article', { role: 'button', tabindex: '0' })
  const remove = dom.element('button', { 'data-tooltip': '移出胶囊', 'aria-label': '移出胶囊' })
  card.append(dom.element('strong', {}, '我的灵感'), remove)
  dom.root.append(card)
  dom.mount()
  dom.focus(card)
  dom.tick(1000)
  assert.deepEqual(dom.visible(), [])
  dom.focus(remove)
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['移出胶囊'])
})

for (const nativeInterest of [false, true]) {
  test(`attachTooltips follows actual card-to-child keyboard focus and clears on exit (native interest ${nativeInterest})`, t => {
    const dom = tooltipDom(t, { nativeInterest })
    const card = dom.element('article', { role: 'button', tabindex: '0', 'data-tooltip': '卡片标题全文' })
    const remove = dom.element('button', { 'data-tooltip': '移出胶囊', 'aria-label': '移出胶囊' })
    card.append(remove)
    dom.root.append(card)
    dom.mount()
    assert.equal(remove.hasAttribute('interestfor'), nativeInterest)
    dom.focus(card)
    dom.tick(0)
    assert.deepEqual(dom.visible(), ['卡片标题全文'])
    dom.focus(remove)
    dom.tick(0)
    assert.deepEqual(dom.visible(), ['移出胶囊'])
    dom.focus(dom.outside)
    dom.tick(1000)
    assert.deepEqual(dom.visible(), [])
  })
}

test('attachTooltips does not revive stale article focus after native child interest ends outside the scope', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const card = dom.element('article', { role: 'button', tabindex: '0', 'data-tooltip': '卡片标题全文' })
  const remove = dom.element('button', { 'data-tooltip': '移出胶囊' })
  card.append(remove)
  dom.root.append(card)
  dom.mount()
  dom.focus(card)
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['卡片标题全文'])
  dom.focus(remove)
  const tip = dom.tipFor(remove)
  assert.ok(tip)
  tip.dispatch('interest', { source: remove })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['移出胶囊'])
  dom.focus(dom.outside)
  tip.dispatch('loseinterest', { source: remove })
  dom.tick(1000)
  assert.deepEqual(dom.visible(), [])
})

test('attachTooltips clears native interest when pointer leaves without loseinterest', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const button = dom.element('button', { 'data-tooltip': '按钮说明' })
  dom.root.append(button)
  dom.mount()
  const tip = dom.tipFor(button)
  tip.dispatch('interest', { source: button })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['按钮说明'])
  button.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: dom.outside })
  dom.tick(200)
  assert.deepEqual(dom.visible(), [])
})

test('attachTooltips drops stale interest on a keyboard-focused trigger so blur really hides', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const button = dom.element('button', { 'aria-label': '刷新连接状态', 'data-tooltip': '刷新连接状态' })
  dom.root.append(button)
  dom.mount()
  dom.focus(button)
  const tip = dom.tipFor(button)
  tip.dispatch('interest', { source: button })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['刷新连接状态'])
  button.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: dom.outside })
  dom.tick(200)
  assert.deepEqual(dom.visible(), ['刷新连接状态'])
  dom.focus(dom.outside)
  dom.tick(200)
  assert.deepEqual(dom.visible(), [])
  dom.tick(1000)
  assert.deepEqual(dom.visible(), [])
})

for (const nativeInterest of [false, true]) {
  test(`attachTooltips does not pin pointer focus after hover leaves (native interest ${nativeInterest})`, t => {
    const dom = tooltipDom(t, { nativeInterest })
    const button = dom.element('button', { 'aria-label': '操作', 'data-tooltip': '操作说明' })
    dom.root.append(button)
    dom.mount()
    dom.focus(button, { visible: false })
    if (nativeInterest) {
      dom.tipFor(button).dispatch('interest', { source: button })
      dom.tick(0)
    } else {
      button.dispatch('pointerover', { pointerType: 'mouse', relatedTarget: dom.outside })
      dom.tick(450)
    }
    assert.deepEqual(dom.visible(), ['操作说明'])
    button.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: dom.outside })
    dom.tick(200)
    assert.deepEqual(dom.visible(), [])
  })
}

test('attachTooltips closes a top-layer hint after leaving its content', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const button = dom.element('button', { 'data-tooltip': '按钮说明' })
  dom.root.append(button)
  dom.mount()
  const tip = dom.tipFor(button)
  tip.dispatch('interest', { source: button })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['按钮说明'])
  button.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: tip })
  tip.dispatch('pointerover', { pointerType: 'mouse', relatedTarget: button })
  dom.tick(200)
  assert.deepEqual(dom.visible(), ['按钮说明'])
  tip.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: dom.outside })
  dom.tick(140)
  assert.deepEqual(dom.visible(), [])
})

test('attachTooltips does not revive stale article hover after a native child leaves the scope', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const card = dom.element('article', { role: 'button', tabindex: '0', 'data-tooltip': '卡片标题全文' })
  const remove = dom.element('button', { 'data-tooltip': '移出胶囊' })
  card.append(remove)
  dom.root.append(card)
  dom.mount()
  card.dispatch('pointerover', { pointerType: 'mouse', relatedTarget: dom.outside })
  dom.tick(450)
  assert.deepEqual(dom.visible(), ['卡片标题全文'])
  card.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: remove })
  remove.dispatch('pointerover', { pointerType: 'mouse', relatedTarget: card })
  const tip = dom.tipFor(remove)
  assert.ok(tip)
  tip.dispatch('interest', { source: remove })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['移出胶囊'])
  remove.dispatch('pointerout', { pointerType: 'mouse', relatedTarget: dom.outside })
  tip.dispatch('loseinterest', { source: remove })
  dom.tick(1000)
  assert.deepEqual(dom.visible(), [])
})

test('attachTooltips updates visible text and ARIA descriptions without duplicating its current accessible name', t => {
  const dom = tooltipDom(t)
  const publish = dom.element('button', { 'aria-label': '发布', 'aria-describedby': 'authored-help', 'data-tooltip': '先写正文再发布' })
  dom.root.append(publish)
  dom.mount()
  const tip = dom.layer.children[0]
  assert.equal(publish.getAttribute('aria-describedby'), `authored-help ${tip.id}`)
  dom.focus(publish)
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['先写正文再发布'])
  publish.setAttribute('data-tooltip', '发布')
  dom.doc.flushMutations()
  assert.equal(publish.getAttribute('aria-describedby'), 'authored-help')
  assert.deepEqual(dom.visible(), ['发布'])
  publish.setAttribute('aria-label', '立即发布')
  dom.doc.flushMutations()
  assert.equal(publish.getAttribute('aria-describedby'), `authored-help ${tip.id}`)
  publish.removeAttribute('data-tooltip')
  dom.doc.flushMutations()
  assert.equal(publish.getAttribute('aria-describedby'), 'authored-help')
  assert.deepEqual(dom.visible(), [])
  assert.equal(dom.layer.children.length, 0)
})

test('attachTooltips moves a static description to its new actual focus owner', t => {
  const dom = tooltipDom(t)
  const first = dom.element('article', { role: 'button', tabindex: '0', 'aria-describedby': 'first-help' })
  const second = dom.element('article', { role: 'button', tabindex: '0', 'aria-describedby': 'second-help' })
  const source = dom.element('span', { 'data-tooltip': 'https://example.com/完整来源路径' }, 'example.com')
  first.append(source)
  dom.root.append(first, second)
  dom.mount()
  const tip = dom.layer.children[0]
  assert.equal(first.getAttribute('aria-describedby'), `first-help ${tip.id}`)
  assert.equal(second.getAttribute('aria-describedby'), 'second-help')
  second.append(source)
  dom.doc.flushMutations()
  assert.equal(first.getAttribute('aria-describedby'), 'first-help')
  assert.equal(second.getAttribute('aria-describedby'), `second-help ${tip.id}`)
  source.remove()
  dom.doc.flushMutations()
  assert.equal(second.getAttribute('aria-describedby'), 'second-help')
  assert.equal(dom.layer.children.length, 0)
})

test('attachTooltips removal and disposal clean only owned hints, attributes, listeners and pending work', t => {
  const dom = tooltipDom(t, { nativeInterest: true })
  const button = dom.element('button', { 'aria-label': '原操作', 'aria-describedby': 'authored-help', 'data-tooltip': '完整操作说明' })
  dom.root.append(button)
  const controller = dom.mount()
  assert.equal(dom.observers.size, 1)
  assert.ok(dom.root.listenerCount > 0)
  assert.ok(dom.win.listenerCount > 0)
  assert.ok(button.hasAttribute('interestfor'))
  dom.focus(button)
  const tip = dom.tipFor(button)
  tip.dispatch('interest', { source: button })
  dom.tick(0)
  assert.deepEqual(dom.visible(), ['完整操作说明'])
  button.remove()
  dom.doc.flushMutations()
  assert.equal(button.getAttribute('aria-describedby'), 'authored-help')
  assert.equal(button.hasAttribute('interestfor'), false)
  assert.equal(dom.layer.children.length, 0)
  const next = dom.element('button', { 'aria-describedby': 'next-help', 'data-tooltip': '稍后操作' })
  dom.root.append(next)
  dom.doc.flushMutations()
  dom.focus(next)
  controller.dispose()
  dom.tick(2000)
  assert.deepEqual(dom.visible(), [])
  assert.equal(next.getAttribute('aria-describedby'), 'next-help')
  assert.equal(next.hasAttribute('interestfor'), false)
  assert.equal(dom.layer.children.length, 0)
  assert.equal(dom.root.listenerCount, 0)
  assert.equal(dom.win.listenerCount, 0)
  assert.equal(dom.observers.size, 0)
  dom.focus(dom.outside)
  dom.focus(next)
  next.setAttribute('data-tooltip', '卸载后不得再注册')
  dom.doc.flushMutations()
  dom.tick(2000)
  assert.equal(dom.layer.children.length, 0)
})
