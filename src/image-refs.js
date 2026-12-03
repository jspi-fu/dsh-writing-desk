/** Local image references in the article, in first-use order. Shared by preflight and export. */
export function imageRefs(article) {
  const refs = String(article ?? '').matchAll(/!\[[^\]]*\]\(\s*(images\/[^)\s]+)\s*\)/g)
  return [...new Set(Array.from(refs, match => match[1]))]
}

const fileName = name => /^[\w.-]+\.[a-zA-Z0-9]+$/.test(name) ? name : null

export function publishImages(fields) {
  const entries = new Map()
  const addFigure = (image, alias) => {
    if (typeof image?.src !== 'string' || !image.src.startsWith('writing-desk/files/')) return
    const file = fileName(image.src.slice('writing-desk/files/'.length))
    const ref = `images/${alias}${file ? file.slice(file.lastIndexOf('.')) : ''}`
    entries.set(ref, { ref, file, image })
  }
  addFigure(fields?.cover, 'cover')
  if (Array.isArray(fields?.images)) fields.images.forEach((image, i) => addFigure(image, `figure-${i + 1}`))
  for (const ref of imageRefs(fields?.article)) {
    if (!entries.has(ref)) entries.set(ref, { ref, file: fileName(ref.slice('images/'.length)) })
  }
  return [...entries.values()]
}
