import { isActiveScreenshotTarget } from './capture-cover'

export interface ScreenshotSelectionTarget {
  tabId: number
  windowId: number
  url: string
}

export interface ScreenshotSelectionLabels {
  instruction: string
  adjustmentHint: string
  useArea: string
  cancel: string
  tooSmall: string
  viewportChanged: string
  sourceChanged: string
  timeout: string
}

export interface ScreenshotSelectionRect {
  x: number
  y: number
  width: number
  height: number
}

export type ScreenshotSelectionResult =
  | { status: 'selected'; rect: ScreenshotSelectionRect; viewport: { width: number; height: number } }
  | { status: 'cancelled' }
  | { status: 'error'; reason: string }

export async function runScreenshotSelection(
  target: ScreenshotSelectionTarget,
  sessionId: string,
  screenshot: string,
  expectedViewport: { width: number; height: number },
  labels: ScreenshotSelectionLabels,
): Promise<ScreenshotSelectionResult> {
  try {
    if (!await isActiveScreenshotTarget(target)) {
      return { status: 'error', reason: labels.sourceChanged }
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: target.tabId },
      world: 'ISOLATED',
      func: screenshotSelectionOverlay,
      args: [sessionId, screenshot, target.url, expectedViewport, labels],
    })
    const result = results[0]?.result as ScreenshotSelectionResult | undefined
    if (!result || !['selected', 'cancelled', 'error'].includes(result.status)) {
      return { status: 'error', reason: 'screenshot selection returned no result' }
    }
    return result
  } catch (error) {
    return { status: 'error', reason: error instanceof Error ? error.message : String(error) }
  }
}

export async function cancelScreenshotSelection(target: ScreenshotSelectionTarget, sessionId: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await chrome.tabs.sendMessage(target.tabId, {
      type: 'DSH_SCREENSHOT_SELECTION_CANCEL',
      sessionId,
    }).catch(() => undefined)
    if (response && typeof response === 'object' && 'ok' in response && response.ok === true) return
    await new Promise(resolve => window.setTimeout(resolve, 100))
  }
}

async function screenshotSelectionOverlay(
  sessionId: string,
  screenshot: string,
  expectedSourceUrl: string,
  expectedViewport: { width: number; height: number },
  labels: ScreenshotSelectionLabels,
): Promise<ScreenshotSelectionResult> {
  const page = document.documentElement
  if (!page) return { status: 'error', reason: 'page document is unavailable' }

  const viewportWidth = Math.max(1, window.innerWidth)
  const viewportHeight = Math.max(1, window.innerHeight)
  const matchesSource = () => document.documentElement === page
    && window.location.href === expectedSourceUrl
    && document.visibilityState === 'visible'
    && window.innerWidth === expectedViewport.width
    && window.innerHeight === expectedViewport.height
  if (!matchesSource()) return { status: 'error', reason: labels.sourceChanged }
  const hostId = `dsh-screenshot-selection-${sessionId}`
  if (document.getElementById(hostId)) {
    return { status: 'error', reason: 'screenshot selection is already open' }
  }

  let cancelled = false
  let finishSelection: ((result: ScreenshotSelectionResult) => void) | null = null
  const onMessage = (
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => {
    if (!message || typeof message !== 'object') return false
    const value = message as { type?: string; sessionId?: string }
    if (value.type !== 'DSH_SCREENSHOT_SELECTION_CANCEL' || value.sessionId !== sessionId) return false
    cancelled = true
    sendResponse({ ok: true })
    finishSelection?.({ status: 'cancelled' })
    return false
  }
  chrome.runtime.onMessage.addListener(onMessage)

  const frozenImage = new Image()
  frozenImage.src = screenshot
  try {
    await frozenImage.decode()
  } catch {
    chrome.runtime.onMessage.removeListener(onMessage)
    return { status: 'error', reason: 'screenshot image could not be decoded' }
  }
  if (cancelled) {
    chrome.runtime.onMessage.removeListener(onMessage)
    return { status: 'cancelled' }
  }
  if (!matchesSource()) {
    chrome.runtime.onMessage.removeListener(onMessage)
    return { status: 'error', reason: labels.sourceChanged }
  }
  const viewportRatio = expectedViewport.width / expectedViewport.height
  const imageRatio = frozenImage.naturalWidth / frozenImage.naturalHeight
  if (!frozenImage.naturalWidth || !frozenImage.naturalHeight
    || Math.abs(imageRatio - viewportRatio) / viewportRatio > 0.02) {
    chrome.runtime.onMessage.removeListener(onMessage)
    return { status: 'error', reason: labels.viewportChanged }
  }

  const setStyles = (element: HTMLElement, styles: Record<string, string>) => {
    for (const [property, value] of Object.entries(styles)) {
      element.style.setProperty(property, value, 'important')
    }
  }

  const host = document.createElement('div')
  host.id = hostId
  setStyles(host, {
    all: 'initial',
    position: 'fixed',
    top: '0',
    left: '0',
    width: `${viewportWidth}px`,
    height: `${viewportHeight}px`,
    'z-index': '2147483647',
    'pointer-events': 'auto',
    'box-sizing': 'border-box',
    isolation: 'isolate',
    'font-family': 'Arial, sans-serif',
    'font-size': '14px',
    'line-height': '1.4',
    color: '#ffffff',
  })

  const shadow = host.attachShadow({ mode: 'closed' })
  const stage = document.createElement('div')
  stage.setAttribute('role', 'dialog')
  stage.setAttribute('aria-modal', 'true')
  stage.setAttribute('aria-label', labels.instruction)
  setStyles(stage, {
    all: 'initial',
    position: 'absolute',
    inset: '0',
    display: 'block',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    'box-sizing': 'border-box',
    'touch-action': 'none',
    'user-select': 'none',
    'font-family': 'Arial, sans-serif',
    'font-size': '14px',
    'line-height': '1.4',
    color: '#ffffff',
    cursor: 'crosshair',
  })

  const background = frozenImage
  background.alt = ''
  background.draggable = false
  setStyles(background, {
    all: 'initial',
    position: 'absolute',
    inset: '0',
    display: 'block',
    width: '100%',
    height: '100%',
    'max-width': 'none',
    'max-height': 'none',
    'object-fit': 'fill',
    'pointer-events': 'none',
  })

  const shade = document.createElement('div')
  setStyles(shade, {
    all: 'initial',
    position: 'absolute',
    inset: '0',
    display: 'block',
    background: 'rgba(0, 0, 0, 0.42)',
    'pointer-events': 'none',
  })

  const selectedImage = document.createElement('div')
  setStyles(selectedImage, {
    all: 'initial',
    position: 'absolute',
    inset: '0',
    display: 'block',
    'background-image': `url("${screenshot}")`,
    'background-repeat': 'no-repeat',
    'background-size': `${viewportWidth}px ${viewportHeight}px`,
    'pointer-events': 'none',
  })

  const selectionBox = document.createElement('div')
  selectionBox.setAttribute('data-dsh-selection', 'true')
  setStyles(selectionBox, {
    all: 'initial',
    position: 'absolute',
    display: 'none',
    'box-sizing': 'border-box',
    border: '1px solid #ffffff',
    'box-shadow': '0 0 0 1px rgba(0, 0, 0, 0.65)',
    cursor: 'move',
  })
  selectionBox.append(selectedImage)

  const handles: Array<{ name: string; left: string; top: string; cursor: string }> = [
    { name: 'nw', left: '0', top: '0', cursor: 'nwse-resize' },
    { name: 'n', left: '50%', top: '0', cursor: 'ns-resize' },
    { name: 'ne', left: '100%', top: '0', cursor: 'nesw-resize' },
    { name: 'e', left: '100%', top: '50%', cursor: 'ew-resize' },
    { name: 'se', left: '100%', top: '100%', cursor: 'nwse-resize' },
    { name: 's', left: '50%', top: '100%', cursor: 'ns-resize' },
    { name: 'sw', left: '0', top: '100%', cursor: 'nesw-resize' },
    { name: 'w', left: '0', top: '50%', cursor: 'ew-resize' },
  ]

  for (const handle of handles) {
    const element = document.createElement('div')
    element.setAttribute('data-dsh-handle', handle.name)
    element.setAttribute('aria-hidden', 'true')
    setStyles(element, {
      all: 'initial',
      position: 'absolute',
      left: handle.left,
      top: handle.top,
      width: '12px',
      height: '12px',
      transform: 'translate(-50%, -50%)',
      'box-sizing': 'border-box',
      border: '1px solid #111827',
      'border-radius': '50%',
      background: '#ffffff',
      cursor: handle.cursor,
      'pointer-events': 'auto',
    })
    selectionBox.append(element)
  }

  const makeButton = (text: string, primary: boolean) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.setAttribute('aria-label', text)
    setStyles(button, {
      all: 'initial',
      display: 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      'box-sizing': 'border-box',
      'min-height': '34px',
      padding: '0 13px',
      border: primary ? '1px solid #ffffff' : '1px solid rgba(255, 255, 255, 0.28)',
      'border-radius': '999px',
      background: primary ? '#ffffff' : 'rgba(15, 23, 42, 0.88)',
      color: primary ? '#111827' : '#ffffff',
      'font-family': 'Arial, sans-serif',
      'font-size': '13px',
      'font-weight': '600',
      'line-height': '1',
      'white-space': 'nowrap',
      cursor: 'pointer',
      outline: '2px solid transparent',
      'outline-offset': '2px',
    })
    button.addEventListener('focus', () => button.style.setProperty('outline-color', '#fbbf24', 'important'))
    button.addEventListener('blur', () => button.style.setProperty('outline-color', 'transparent', 'important'))
    return button
  }

  const useButton = makeButton(labels.useArea, true)
  const cancelButton = makeButton(labels.cancel, false)
  const toolbar = document.createElement('div')
  setStyles(toolbar, {
    all: 'initial',
    position: 'absolute',
    display: 'none',
    'align-items': 'center',
    gap: '8px',
    padding: '5px',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    'border-radius': '999px',
    background: 'rgba(15, 23, 42, 0.96)',
    'box-shadow': '0 8px 26px rgba(0, 0, 0, 0.36)',
    'z-index': '3',
  })
  toolbar.append(useButton, cancelButton)

  const instruction = document.createElement('div')
  instruction.setAttribute('role', 'status')
  const instructionText = document.createTextNode(labels.instruction)
  setStyles(instruction, {
    all: 'initial',
    position: 'absolute',
    top: '16px',
    left: '50%',
    display: 'flex',
    'align-items': 'center',
    gap: '12px',
    'max-width': 'calc(100% - 24px)',
    padding: '8px 10px 8px 14px',
    transform: 'translateX(-50%)',
    'box-sizing': 'border-box',
    border: '1px solid rgba(255, 255, 255, 0.18)',
    'border-radius': '999px',
    background: 'rgba(15, 23, 42, 0.94)',
    color: '#ffffff',
    'font-family': 'Arial, sans-serif',
    'font-size': '13px',
    'line-height': '1.35',
    'text-align': 'center',
    'box-shadow': '0 8px 26px rgba(0, 0, 0, 0.3)',
    'z-index': '4',
    'pointer-events': 'auto',
  })
  const instructionCancel = makeButton(labels.cancel, false)
  instructionCancel.setAttribute('aria-label', labels.cancel)
  setStyles(instructionCancel, { 'min-height': '30px', padding: '0 11px' })
  instruction.append(instructionText, instructionCancel)

  stage.append(background, shade, selectionBox, toolbar, instruction)
  shadow.append(stage)

  return new Promise(resolve => {
    let selection: ScreenshotSelectionRect | null = null
    let drag: {
      pointerId: number
      mode: 'draw' | 'move' | 'resize'
      handle: string
      startX: number
      startY: number
      origin: ScreenshotSelectionRect | null
    } | null = null
    let settled = false
    let timerId = 0
    let identityInterval = 0
    let observer: MutationObserver | null = null

    const finish = (result: ScreenshotSelectionResult) => {
      if (settled) return
      settled = true
      window.clearTimeout(timerId)
      window.clearInterval(identityInterval)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('popstate', onIdentityChange)
      window.removeEventListener('hashchange', onIdentityChange)
      document.removeEventListener('visibilitychange', onIdentityChange)
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerup', onPointerEnd)
      stage.removeEventListener('pointercancel', onPointerEnd)
      stage.removeEventListener('wheel', preventScroll)
      stage.removeEventListener('touchmove', preventScroll)
      chrome.runtime.onMessage.removeListener(onMessage)
      observer?.disconnect()
      if (drag && stage.hasPointerCapture(drag.pointerId)) {
        try {
          stage.releasePointerCapture(drag.pointerId)
        } catch {
        }
      }
      drag = null
      finishSelection = null
      host.remove()
      resolve(result)
    }
    finishSelection = finish

    const renderSelection = () => {
      if (!selection) {
        selectionBox.style.setProperty('display', 'none', 'important')
        toolbar.style.setProperty('display', 'none', 'important')
        instructionCancel.style.setProperty('display', 'inline-flex', 'important')
        return
      }

      setStyles(selectionBox, {
        display: 'block',
        left: `${selection.x}px`,
        top: `${selection.y}px`,
        width: `${selection.width}px`,
        height: `${selection.height}px`,
      })
      setStyles(selectedImage, {
        'background-position': `${-selection.x}px ${-selection.y}px`,
      })
      toolbar.style.setProperty('display', 'flex', 'important')
      instructionCancel.style.setProperty('display', 'none', 'important')
      const toolbarWidth = toolbar.getBoundingClientRect().width
      const toolbarHeight = toolbar.getBoundingClientRect().height
      const left = Math.max(8, Math.min(viewportWidth - toolbarWidth - 8, selection.x))
      let top = selection.y - toolbarHeight - 10
      if (top < 8) top = selection.y + selection.height + 10
      top = Math.max(8, Math.min(viewportHeight - toolbarHeight - 8, top))
      setStyles(toolbar, { left: `${left}px`, top: `${top}px` })
    }

    const onResize = () => finish({ status: 'error', reason: labels.viewportChanged })
    const onIdentityChange = () => {
      if (window.location.href !== expectedSourceUrl || document.visibilityState !== 'visible') {
        finish({ status: 'error', reason: labels.sourceChanged })
      } else if (window.innerWidth !== expectedViewport.width || window.innerHeight !== expectedViewport.height) {
        finish({ status: 'error', reason: labels.viewportChanged })
      }
    }
    const preventScroll = (event: Event) => event.preventDefault()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        finish({ status: 'cancelled' })
        return
      }

      if ([' ', 'PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault()
      }

      if (event.key !== 'Tab') return
      const focusable = selection ? [useButton, cancelButton] : [instructionCancel]
      const current = shadow.activeElement
      const index = focusable.indexOf(current as HTMLButtonElement)
      if (event.shiftKey && index <= 0) {
        event.preventDefault()
        focusable[focusable.length - 1].focus()
      } else if (!event.shiftKey && index === focusable.length - 1) {
        event.preventDefault()
        focusable[0].focus()
      }
    }

    const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
    const point = (event: PointerEvent) => ({
      x: clamp(event.clientX, 0, viewportWidth),
      y: clamp(event.clientY, 0, viewportHeight),
    })

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element | null)?.closest('button')) return
      const target = event.target as Element | null
      const handle = target?.closest('[data-dsh-handle]')?.getAttribute('data-dsh-handle') || ''
      const insideSelection = Boolean(target?.closest('[data-dsh-selection]'))
      const position = point(event)
      const mode = handle ? 'resize' : insideSelection && selection ? 'move' : 'draw'
      drag = {
        pointerId: event.pointerId,
        mode,
        handle,
        startX: position.x,
        startY: position.y,
        origin: selection ? { ...selection } : null,
      }
      if (mode === 'draw') {
        selection = null
        instructionText.textContent = labels.instruction
        instructionCancel.focus()
        renderSelection()
      }
      event.preventDefault()
      try {
        stage.setPointerCapture(event.pointerId)
      } catch {
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!drag || drag.pointerId !== event.pointerId) return
      const position = point(event)
      const deltaX = position.x - drag.startX
      const deltaY = position.y - drag.startY

      if (drag.mode === 'draw') {
        selection = {
          x: Math.min(drag.startX, position.x),
          y: Math.min(drag.startY, position.y),
          width: Math.abs(position.x - drag.startX),
          height: Math.abs(position.y - drag.startY),
        }
      } else if (drag.mode === 'move' && drag.origin) {
        selection = {
          ...drag.origin,
          x: clamp(drag.origin.x + deltaX, 0, viewportWidth - drag.origin.width),
          y: clamp(drag.origin.y + deltaY, 0, viewportHeight - drag.origin.height),
        }
      } else if (drag.mode === 'resize' && drag.origin) {
        const origin = drag.origin
        let left = origin.x
        let top = origin.y
        let right = origin.x + origin.width
        let bottom = origin.y + origin.height
        if (drag.handle.includes('w')) left = clamp(origin.x + deltaX, 0, right - 16)
        if (drag.handle.includes('e')) right = clamp(origin.x + origin.width + deltaX, left + 16, viewportWidth)
        if (drag.handle.includes('n')) top = clamp(origin.y + deltaY, 0, bottom - 16)
        if (drag.handle.includes('s')) bottom = clamp(origin.y + origin.height + deltaY, top + 16, viewportHeight)
        selection = { x: left, y: top, width: right - left, height: bottom - top }
      }
      renderSelection()
      event.preventDefault()
    }

    const onPointerEnd = (event: PointerEvent) => {
      if (!drag || drag.pointerId !== event.pointerId) return
      if (drag.mode === 'draw' && (!selection || selection.width < 16 || selection.height < 16)) {
        selection = null
        instructionText.textContent = labels.tooSmall
      } else {
        instructionText.textContent = labels.adjustmentHint
      }
      drag = null
      renderSelection()
      if (selection) useButton.focus()
      event.preventDefault()
    }

    const confirm = () => {
      if (!selection || selection.width < 16 || selection.height < 16) return
      finish({
        status: 'selected',
        rect: { ...selection },
        viewport: { width: viewportWidth, height: viewportHeight },
      })
    }

    useButton.addEventListener('click', confirm)
    cancelButton.addEventListener('click', () => finish({ status: 'cancelled' }))
    instructionCancel.addEventListener('click', () => finish({ status: 'cancelled' }))
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerEnd)
    stage.addEventListener('pointercancel', onPointerEnd)
    stage.addEventListener('wheel', preventScroll, { passive: false })
    stage.addEventListener('touchmove', preventScroll, { passive: false })
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('popstate', onIdentityChange)
    window.addEventListener('hashchange', onIdentityChange)
    document.addEventListener('visibilitychange', onIdentityChange)
    page.append(host)
    observer = new MutationObserver(() => {
      if (!host.isConnected) finish({ status: 'error', reason: 'screenshot selection layer was removed' })
    })
    observer.observe(page, { childList: true })
    observer.observe(document, { childList: true })
    identityInterval = window.setInterval(onIdentityChange, 250)
    timerId = window.setTimeout(() => finish({ status: 'error', reason: labels.timeout }), 300000)
    instructionCancel.focus()
  })
}
