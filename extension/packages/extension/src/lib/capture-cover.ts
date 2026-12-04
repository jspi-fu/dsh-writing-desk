import { createLogger } from './logger'

const logger = createLogger('CoverCapture')

const MAX_WIDTH = 1280
const MAX_DATA_URL_LENGTH = 1024 * 1024
const START_QUALITY = 0.72
const MIN_QUALITY = 0.5

export interface CoverCaptureResult {
  dataUrl: string | null
  reason: string
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('cover image could not be decoded'))
    image.src = src
  })
}

async function resolveWindowId(tabId?: number): Promise<number | undefined> {
  if (typeof tabId === 'number' && Number.isInteger(tabId) && tabId > 0) {
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (tab) {
      if (tab.active !== true) await chrome.tabs.update(tabId, { active: true }).catch(() => null)
      if (typeof tab.windowId === 'number') return tab.windowId
    }
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => [])
  return typeof active?.windowId === 'number' ? active.windowId : undefined
}

async function captureRaw(windowId: number | undefined): Promise<{ raw: string } | { error: string }> {
  const options = { format: 'jpeg' as const, quality: 72 }
  try {
    const raw = windowId === undefined
      ? await chrome.tabs.captureVisibleTab(options)
      : await chrome.tabs.captureVisibleTab(windowId, options)
    return raw ? { raw } : { error: 'empty capture' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

async function captureWithRetry(tabId?: number): Promise<{ raw: string } | { error: string }> {
  const windowId = await resolveWindowId(tabId)
  const first = await captureRaw(windowId)
  if ('raw' in first) return first
  logger.warn('captureVisibleTab failed with windowId:', first.error)
  if (windowId === undefined) return first
  const second = await captureRaw(undefined)
  if ('raw' in second) return second
  logger.warn('captureVisibleTab failed without windowId:', second.error)
  return { error: `${first.error} / ${second.error}` }
}

export async function captureVisibleTabCover(tabId?: number): Promise<CoverCaptureResult> {
  const captured = await captureWithRetry(tabId)
  if ('error' in captured) return { dataUrl: null, reason: captured.error }

  let image: HTMLImageElement
  try {
    image = await loadImage(captured.raw)
  } catch (error) {
    return { dataUrl: null, reason: error instanceof Error ? error.message : String(error) }
  }
  if (!image.naturalWidth || !image.naturalHeight) return { dataUrl: null, reason: 'screenshot has no size' }

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return { dataUrl: null, reason: 'canvas unavailable' }

  let scale = Math.min(1, MAX_WIDTH / image.naturalWidth)
  let quality = START_QUALITY

  for (let attempt = 0; attempt < 10; attempt++) {
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.width = width
    canvas.height = height

    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)

    const dataUrl = canvas.toDataURL('image/jpeg', quality)
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) return { dataUrl, reason: '' }

    if (quality > MIN_QUALITY) {
      quality = Math.max(MIN_QUALITY, quality - 0.1)
    } else {
      scale *= 0.75
    }
  }

  return { dataUrl: null, reason: `screenshot still over ${MAX_DATA_URL_LENGTH} bytes after compression` }
}