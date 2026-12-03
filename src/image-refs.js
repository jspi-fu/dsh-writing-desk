/** Local image references in the article, in first-use order. Shared by preflight and export. */
export function imageRefs(article) {
  const refs = String(article ?? '').matchAll(/!\[[^\]]*\]\(\s*(images\/[^)\s]+)\s*\)/g)
  return [...new Set(Array.from(refs, match => match[1]))]
}
