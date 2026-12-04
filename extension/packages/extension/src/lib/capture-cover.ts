const MAX_WIDTH = 1280
const MAX_DATA_URL_LENGTH = 1024 * 1024
const START_QUALITY = 0.72
const MIN_QUALITY = 0.5

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('cover image could not be decoded'))
    image.src = src
  })
}

export async function captureVisibleTabCover(): Promise<string | null> {
  let raw: string
  try {
    raw = await chrome.tabs.captureVisibleTab({ format: 'jpeg', quality: 72 })
  } catch {
    return null
  }

  try {
    const image = await loadImage(raw)
    if (!image.naturalWidth || !image.naturalHeight) return null

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return null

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
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) return dataUrl

      if (quality > MIN_QUALITY) {
        quality = Math.max(MIN_QUALITY, quality - 0.1)
      } else {
        scale *= 0.75
      }
    }

    return null
  } catch {
    return null
  }
}