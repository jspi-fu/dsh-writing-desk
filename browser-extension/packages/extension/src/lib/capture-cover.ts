import type { CoverCropRect } from './cover-crop'

const MAX_WIDTH = 1280
const MAX_DATA_URL_LENGTH = 1024 * 1024
const START_QUALITY = 0.72
const MIN_QUALITY = 0.5

export interface CoverCaptureResult {
  dataUrl: string | null
  reason: string
}

export interface CapturedScreenshot extends CoverCaptureResult {
  width: number
  height: number
  viewport: { width: number; height: number } | null
}

export interface ScreenshotCaptureTarget {
  tabId: number
  windowId: number
  url: string
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('cover image could not be decoded'))
    image.src = src
  })
}

function encodeCover(
  sourceWidth: number,
  sourceHeight: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void,
): CoverCaptureResult {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return { dataUrl: null, reason: 'canvas unavailable' }

  let scale = Math.min(1, MAX_WIDTH / sourceWidth)
  let quality = START_QUALITY

  for (let attempt = 0; attempt < 10; attempt++) {
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))
    canvas.width = width
    canvas.height = height

    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    draw(context, width, height)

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

async function getActiveTarget(target: ScreenshotCaptureTarget): Promise<chrome.tabs.Tab | null> {
  const [tab, sourceWindow] = await Promise.all([
    chrome.tabs.get(target.tabId).catch(() => null),
    chrome.windows.get(target.windowId).catch(() => null),
  ])
  if (!tab || !sourceWindow?.focused || tab.windowId !== target.windowId
    || tab.active !== true || tab.url !== target.url) return null

  const [activeTab] = await chrome.tabs.query({ active: true, windowId: target.windowId }).catch(() => [])
  return activeTab?.id === target.tabId ? tab : null
}

export async function isActiveScreenshotTarget(target: ScreenshotCaptureTarget): Promise<boolean> {
  return Boolean(await getActiveTarget(target))
}

async function getTargetViewport(target: ScreenshotCaptureTarget): Promise<{ width: number; height: number } | null> {
  if (!await getActiveTarget(target)) return null

  const [result] = await chrome.scripting.executeScript({
    target: { tabId: target.tabId },
    world: 'ISOLATED',
    func: () => ({
      url: window.location.href,
      visible: document.visibilityState === 'visible',
      width: window.innerWidth,
      height: window.innerHeight,
    }),
  }).catch(() => [])
  const value = result?.result as { url?: unknown; visible?: unknown; width?: unknown; height?: unknown } | undefined
  if (value?.url !== target.url || value.visible !== true
    || !Number.isFinite(value.width) || !Number.isFinite(value.height)
    || Number(value.width) <= 0 || Number(value.height) <= 0) return null

  return { width: Number(value.width), height: Number(value.height) }
}

function sameViewport(
  left: { width: number; height: number },
  right: { width: number; height: number },
): boolean {
  return left.width === right.width && left.height === right.height
}

export async function captureVisibleTabForTarget(target: ScreenshotCaptureTarget): Promise<CapturedScreenshot> {
  let sourceChanged = false
  const onActivated = (activeInfo: { tabId: number; windowId: number }) => {
    if (activeInfo.windowId === target.windowId && activeInfo.tabId !== target.tabId) sourceChanged = true
  }
  const onFocusChanged = (windowId: number) => {
    if (windowId !== target.windowId) sourceChanged = true
  }
  const onUpdated = (tabId: number, changeInfo: { status?: string; url?: string }) => {
    if (tabId === target.tabId && (changeInfo.status === 'loading' || typeof changeInfo.url === 'string')) {
      sourceChanged = true
    }
  }
  const onRemoved = (tabId: number) => {
    if (tabId === target.tabId) sourceChanged = true
  }
  chrome.tabs.onActivated.addListener(onActivated)
  chrome.windows.onFocusChanged.addListener(onFocusChanged)
  chrome.tabs.onUpdated.addListener(onUpdated)
  chrome.tabs.onRemoved.addListener(onRemoved)

  try {
    const viewport = await getTargetViewport(target)
    if (!viewport) {
      return { dataUrl: null, width: 0, height: 0, viewport: null, reason: 'source tab is no longer active' }
    }

    const raw = await chrome.tabs.captureVisibleTab(target.windowId, { format: 'jpeg', quality: 90 })
    if (!raw) return { dataUrl: null, width: 0, height: 0, viewport: null, reason: 'empty capture' }

    const currentViewport = await getTargetViewport(target)
    if (sourceChanged || !currentViewport || !sameViewport(viewport, currentViewport)) {
      return { dataUrl: null, width: 0, height: 0, viewport: null, reason: 'source tab changed during capture' }
    }

    const image = await loadImage(raw)
    if (!image.naturalWidth || !image.naturalHeight) {
      return { dataUrl: null, width: 0, height: 0, viewport: null, reason: 'screenshot has no size' }
    }

    const encoded = encodeCover(image.naturalWidth, image.naturalHeight, (context, width, height) => {
      context.drawImage(image, 0, 0, width, height)
    })
    if (!encoded.dataUrl) {
      return { dataUrl: null, width: 0, height: 0, viewport: null, reason: encoded.reason }
    }

    const compressed = await loadImage(encoded.dataUrl)
    const finalViewport = await getTargetViewport(target)
    if (sourceChanged || !finalViewport || !sameViewport(viewport, finalViewport)) {
      return { dataUrl: null, width: 0, height: 0, viewport: null, reason: 'source tab changed during capture' }
    }

    return {
      dataUrl: encoded.dataUrl,
      width: compressed.naturalWidth,
      height: compressed.naturalHeight,
      viewport,
      reason: '',
    }
  } catch (error) {
    return {
      dataUrl: null,
      width: 0,
      height: 0,
      viewport: null,
      reason: error instanceof Error ? error.message : String(error),
    }
  } finally {
    chrome.tabs.onActivated.removeListener(onActivated)
    chrome.windows.onFocusChanged.removeListener(onFocusChanged)
    chrome.tabs.onUpdated.removeListener(onUpdated)
    chrome.tabs.onRemoved.removeListener(onRemoved)
  }
}

export async function createCoverFromCrop(
  source: string,
  crop: CoverCropRect,
): Promise<CoverCaptureResult> {
  let image: HTMLImageElement
  try {
    image = await loadImage(source)
  } catch (error) {
    return { dataUrl: null, reason: error instanceof Error ? error.message : String(error) }
  }
  if (!image.naturalWidth || !image.naturalHeight) return { dataUrl: null, reason: 'screenshot has no size' }
  if (![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite)
    || crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0
    || crop.x + crop.width > image.naturalWidth + 1
    || crop.y + crop.height > image.naturalHeight + 1) {
    return { dataUrl: null, reason: 'cover crop is outside the screenshot' }
  }

  return encodeCover(crop.width, crop.height, (context, width, height) => {
    context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
  })
}
