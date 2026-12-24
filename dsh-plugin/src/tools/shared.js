export const BODY_PREVIEW = 4000
export const BODY_PAGE_LIMIT = 20000
export const ARTICLE_PREVIEW = 1200
export const ARTICLE_PAGE_LIMIT = 20000

export function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export function stringList(value, field) {
  if (!Array.isArray(value) || value.some(row => typeof row !== 'string')) throw invalid(`${field} 必须是字符串数组`)
  return value
}

function textPage(value, offset, limit) {
  const text = typeof value === 'string' ? value : ''
  const end = Math.min(offset + limit, text.length)
  return {
    text: text.slice(offset, end),
    truncated: end < text.length,
    offset,
    total: text.length,
    nextOffset: end < text.length ? end : null,
  }
}

export function articlePage(article, { fullArticle, articleOffset, articleLimit }) {
  return textPage(article, fullArticle ? articleOffset : 0, fullArticle ? articleLimit : ARTICLE_PREVIEW)
}

export function bodyPage(body, { fullBody, bodyOffset, bodyLimit }) {
  return textPage(body, fullBody ? bodyOffset : 0, fullBody ? bodyLimit : BODY_PREVIEW)
}

export function pageOptions(args) {
  const articleOffset = args.articleOffset === undefined ? 0 : args.articleOffset
  const articleLimit = args.articleLimit === undefined ? ARTICLE_PAGE_LIMIT : args.articleLimit
  if (!Number.isSafeInteger(articleOffset) || articleOffset < 0) throw invalid('articleOffset 必须是非负整数')
  if (!Number.isSafeInteger(articleLimit) || articleLimit < 1) throw invalid('articleLimit 必须是正整数')
  return { fullArticle: args.fullArticle === true, articleOffset, articleLimit: Math.min(articleLimit, ARTICLE_PAGE_LIMIT) }
}

export function bodyOptions(args) {
  const bodyOffset = args.bodyOffset === undefined ? 0 : args.bodyOffset
  const bodyLimit = args.bodyLimit === undefined ? BODY_PAGE_LIMIT : args.bodyLimit
  if (!Number.isSafeInteger(bodyOffset) || bodyOffset < 0) throw invalid('bodyOffset 必须是非负整数')
  if (!Number.isSafeInteger(bodyLimit) || bodyLimit < 1) throw invalid('bodyLimit 必须是正整数')
  return { fullBody: args.fullBody === true, bodyOffset, bodyLimit: Math.min(bodyLimit, BODY_PAGE_LIMIT) }
}
