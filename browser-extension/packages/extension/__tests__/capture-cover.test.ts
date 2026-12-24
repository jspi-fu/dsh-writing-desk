import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureVisibleTabForTarget, createCoverFromCrop } from '../src/lib/capture-cover'

interface FakeContext {
  fillStyle: string
  fillRect: ReturnType<typeof vi.fn>
  drawImage: ReturnType<typeof vi.fn>
}

interface FakeCanvas {
  width: number
  height: number
  getContext: () => FakeContext
  toDataURL: (type: string, quality: number) => string
}

let imageSize = { width: 2560, height: 1600 }
let encode: (canvas: FakeCanvas, quality: number) => string = () => 'data:image/jpeg;base64,AAAA'
const canvases: FakeCanvas[] = []
const contexts: FakeContext[] = []

class FakeImage {
  naturalWidth = 0
  naturalHeight = 0
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(_value: string) {
    this.naturalWidth = imageSize.width
    this.naturalHeight = imageSize.height
    queueMicrotask(() => this.onload?.())
  }
}

function installCanvas() {
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`)
      const context: FakeContext = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
      const canvas: FakeCanvas = {
        width: 0,
        height: 0,
        getContext: () => context,
        toDataURL: (_type: string, quality: number) => encode(canvas, quality),
      }
      contexts.push(context)
      canvases.push(canvas)
      return canvas
    },
  })
  vi.stubGlobal('Image', FakeImage)
}

function installChrome(raw: string) {
  const event = { addListener: vi.fn(), removeListener: vi.fn() }
  vi.stubGlobal('chrome', {
    tabs: {
      get: vi.fn(async () => ({ id: 7, windowId: 3, active: true, url: 'https://example.com/a' })),
      query: vi.fn(async () => [{ id: 7 }]),
      captureVisibleTab: vi.fn(async () => raw),
      onActivated: event,
      onUpdated: event,
      onRemoved: event,
    },
    windows: {
      get: vi.fn(async () => ({ focused: true })),
      onFocusChanged: event,
    },
    scripting: {
      executeScript: vi.fn(async () => [{
        result: { url: 'https://example.com/a', visible: true, width: 1280, height: 800 },
      }]),
    },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  canvases.length = 0
  contexts.length = 0
  imageSize = { width: 2560, height: 1600 }
  encode = () => 'data:image/jpeg;base64,AAAA'
})

describe('封面截图分辨率', () => {
  it('把原始截图按设备像素尺寸交给框选和裁剪，不先缩到 1280px', async () => {
    const raw = `data:image/jpeg;base64,${'R'.repeat(2_000_000)}`
    installCanvas()
    installChrome(raw)

    const result = await captureVisibleTabForTarget({
      tabId: 7,
      windowId: 3,
      url: 'https://example.com/a',
    })

    expect(result.dataUrl).toBe(raw)
    expect(result.width).toBe(2560)
    expect(result.height).toBe(1600)
    expect(result.viewport).toEqual({ width: 1280, height: 800 })
    expect(canvases).toHaveLength(0)
  })

  it('按选区在截图中的像素尺寸裁剪，不额外缩小', async () => {
    installCanvas()
    imageSize = { width: 2560, height: 1600 }

    const result = await createCoverFromCrop('data:image/jpeg;base64,RAW', {
      x: 100,
      y: 100,
      width: 1600,
      height: 900,
    })

    expect(result.dataUrl).toBe('data:image/jpeg;base64,AAAA')
    expect(canvases).toHaveLength(1)
    expect(canvases[0].width).toBe(1600)
    expect(canvases[0].height).toBe(900)
    expect(contexts[0].drawImage.mock.calls[0].slice(1))
      .toEqual([100, 100, 1600, 900, 0, 0, 1600, 900])
  })

  it('超过桥上限时先降质量，仍超限才缩分辨率', async () => {
    installCanvas()
    imageSize = { width: 2560, height: 1600 }
    encode = (canvas, quality) => {
      const pixels = canvas.width * canvas.height
      const length = Math.round(2_000_000 * quality * (pixels / (1600 * 900)))
      return `data:image/jpeg;base64,${'A'.repeat(length)}`
    }

    const result = await createCoverFromCrop('data:image/jpeg;base64,RAW', {
      x: 0,
      y: 0,
      width: 1600,
      height: 900,
    })

    expect(result.dataUrl).not.toBeNull()
    expect(result.dataUrl!.length).toBeLessThanOrEqual(1_000_000)
    const last = canvases[canvases.length - 1]
    expect(last.width).toBeGreaterThan(1280)
    expect(last.width).toBeLessThan(1600)
    expect(last.height).toBeLessThan(900)
  })
})
