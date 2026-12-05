export interface CoverCropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ScreenshotSelectionRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ScreenshotViewport {
  width: number
  height: number
}

export function mapSelectionToImage(
  selection: ScreenshotSelectionRect,
  viewport: ScreenshotViewport,
  image: ScreenshotViewport,
): CoverCropRect {
  if (![viewport.width, viewport.height, image.width, image.height].every(Number.isFinite)
    || viewport.width <= 0 || viewport.height <= 0 || image.width <= 0 || image.height <= 0) {
    throw new Error('screenshot dimensions must be finite and positive')
  }
  const viewportRatio = viewport.width / viewport.height
  const imageRatio = image.width / image.height
  if (Math.abs(viewportRatio - imageRatio) / viewportRatio > 0.02) {
    throw new Error('screenshot image does not match the viewport ratio')
  }
  if (![selection.x, selection.y, selection.width, selection.height].every(Number.isFinite)
    || selection.x < 0 || selection.y < 0 || selection.width <= 0 || selection.height <= 0
    || selection.x + selection.width > viewport.width + 0.01
    || selection.y + selection.height > viewport.height + 0.01) {
    throw new Error('screenshot selection is outside the viewport')
  }

  const scaleX = image.width / viewport.width
  const scaleY = image.height / viewport.height
  const x = Math.max(0, Math.min(image.width, selection.x * scaleX))
  const y = Math.max(0, Math.min(image.height, selection.y * scaleY))
  const right = Math.max(x, Math.min(image.width, (selection.x + selection.width) * scaleX))
  const bottom = Math.max(y, Math.min(image.height, (selection.y + selection.height) * scaleY))

  return { x, y, width: right - x, height: bottom - y }
}
