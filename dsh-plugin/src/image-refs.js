/** Local image references in the article, in first-use order. Shared by preflight and export. */
export function imageRefs(article) {
  const refs = String(article ?? '').matchAll(/!\[[^\]]*\]\(\s*(images\/[^)\s]+)\s*\)/g)
  return [...new Set(Array.from(refs, match => match[1]))]
}

const fileName = name => /^[\w.-]+\.[a-zA-Z0-9]+$/.test(name) ? name : null
const FILE_PREFIX = '/writing-desk/files/'
const fileOf = src => {
  if (typeof src !== 'string') return null
  const path = src.startsWith(FILE_PREFIX) ? src : src.startsWith('writing-desk/files/') ? `/${src}` : null
  return path ? fileName(path.slice(FILE_PREFIX.length)) : null
}

export function publishImages(fields) {
  const entries = new Map()
  const addFigure = (image, alias) => {
    const file = fileOf(image?.src)
    if (!file) return
    const ref = `images/${alias}${file.slice(file.lastIndexOf('.'))}`
    entries.set(ref, { ref, file, image })
  }
  addFigure(fields?.cover, 'cover')
  if (Array.isArray(fields?.images)) fields.images.forEach((image, i) => addFigure(image, `figure-${i + 1}`))
  for (const ref of imageRefs(fields?.article)) {
    if (!entries.has(ref)) entries.set(ref, { ref, file: fileName(ref.slice('images/'.length)) })
  }
  return [...entries.values()]
}
