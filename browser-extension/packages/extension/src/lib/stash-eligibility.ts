export type StashBlockReason = 'restricted' | 'web-store' | 'file' | 'empty' | 'no-permission'

export const STASH_BLOCK_REASONS: readonly StashBlockReason[] = [
  'restricted',
  'web-store',
  'file',
  'empty',
  'no-permission',
]

export interface StashReasonCopy {
  title: string
  advice: string
}

const REASON_COPY: Record<StashBlockReason, StashReasonCopy> = {
  restricted: {
    title: '浏览器内部页面不能收录',
    advice: 'chrome://、edge:// 这类页面不开放给扩展。打开一个普通网页再试。',
  },
  'web-store': {
    title: '应用商店页面不能收录',
    advice: 'Chrome 应用商店不允许扩展读取。打开要收录的文章页面再试。',
  },
  file: {
    title: '本地文件页面不能收录',
    advice: '本地文件页面扩展读不到，把正文粘贴进来即可。',
  },
  empty: {
    title: '这个页面没有可收录的正文',
    advice: '打开文章页面再试，或把正文粘贴进来。',
  },
  'no-permission': {
    title: '没有读取这个页面的权限',
    advice: '刷新页面后重试；仍不行就打开扩展详情确认这个站点已授权，或把正文粘贴进来。',
  },
}

const WEB_STORE_HOSTS = new Set(['chromewebstore.google.com'])

export function isStashBlockReason(value: unknown): value is StashBlockReason {
  return typeof value === 'string' && (STASH_BLOCK_REASONS as readonly string[]).includes(value)
}

export function blockReasonForUrl(value: string | undefined): StashBlockReason | null {
  const url = (value ?? '').trim()
  if (!url) return 'empty'

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'empty'
  }

  if (parsed.protocol === 'file:') return 'file'
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'restricted'
  if (WEB_STORE_HOSTS.has(parsed.hostname)) return 'web-store'
  if (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) return 'web-store'
  return null
}

export function reasonCopy(reason: StashBlockReason): StashReasonCopy {
  return REASON_COPY[reason]
}