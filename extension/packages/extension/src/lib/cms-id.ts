export const CMS_PROTOCOLS = ['wordpress', 'typecho', 'metaweblog'] as const
export type CmsProtocol = (typeof CMS_PROTOCOLS)[number]

export function normalizeCmsUrl(raw: string): string {
  const trimmed = String(raw ?? '').trim()
  try {
    const url = new URL(trimmed)
    url.hash = ''
    url.search = ''
    const pathname = url.pathname.replace(/\/+$/, '') || '/'
    const port = url.port ? `:${url.port}` : ''
    return `${url.protocol}//${url.hostname.toLowerCase()}${port}${pathname}`
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase()
  }
}

function hash32(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function cmsAccountId(account: { type: CmsProtocol; url: string; username: string }): string {
  const protocol = /^[a-z]+$/.test(account.type) ? account.type : 'site'
  const key = [protocol, normalizeCmsUrl(account.url), String(account.username ?? '').trim()].join('\n')
  return `cms_${protocol}_${hash32(key)}`
}
