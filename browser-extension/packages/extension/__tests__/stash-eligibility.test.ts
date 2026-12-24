import { afterAll, describe, expect, it } from 'vitest'
import { setActiveLang, t } from '../src/lib/i18n'
import {
  blockReasonForUrl,
  isStashBlockReason,
  reasonCopy,
  STASH_BLOCK_REASONS,
} from '../src/lib/stash-eligibility'

const SOURCE_SWITCH_COPY = [
  '页面已经切换到 {host}',
  '当前编辑还没有收录，切过去会丢掉这些修改。',
  '切到当前页',
  '页面已经切换，本次改动没有提交。',
  '标签没能同步到工作台',
]

afterAll(() => setActiveLang('zh'))

describe('资格预检:哪些页面不能收录', () => {
  it('普通网页放行', () => {
    expect(blockReasonForUrl('https://example.com/post')).toBeNull()
    expect(blockReasonForUrl('http://example.com/')).toBeNull()
  })

  it('chrome:// edge:// devtools:// about: 等内部页 → restricted', () => {
    const urls = [
      'chrome://settings',
      'chrome://newtab/',
      'edge://settings',
      'devtools://devtools/bundled/inspector.html',
      'about:blank',
      'chrome-extension://abc/page.html',
      'view-source:https://example.com',
    ]
    for (const url of urls) expect(blockReasonForUrl(url)).toBe('restricted')
  })

  it('应用商店页面 → web-store', () => {
    expect(blockReasonForUrl('https://chromewebstore.google.com/detail/xyz')).toBe('web-store')
    expect(blockReasonForUrl('https://chrome.google.com/webstore/detail/xyz')).toBe('web-store')
  })

  it('本地文件 → file', () => {
    expect(blockReasonForUrl('file:///D:/note.md')).toBe('file')
  })

  it('没有网址 → empty', () => {
    expect(blockReasonForUrl('')).toBe('empty')
    expect(blockReasonForUrl(undefined)).toBe('empty')
    expect(blockReasonForUrl('不是网址')).toBe('empty')
  })

  it('只认白名单原因', () => {
    for (const reason of STASH_BLOCK_REASONS) expect(isStashBlockReason(reason)).toBe(true)
    expect(isStashBlockReason('unknown')).toBe(false)
    expect(isStashBlockReason(undefined)).toBe(false)
  })
})

describe('资格预检:为什么不能收录、怎么办', () => {
  it('每种原因都有标题与可操作建议', () => {
    const titles = new Set<string>()
    for (const reason of STASH_BLOCK_REASONS) {
      const copy = reasonCopy(reason)
      expect(copy.title.trim().length).toBeGreaterThan(0)
      expect(copy.advice.trim().length).toBeGreaterThan(0)
      titles.add(copy.title)
    }
    expect(titles.size).toBe(STASH_BLOCK_REASONS.length)
  })

  it('本地文件的说明只承诺真正能做到的事', () => {
    const copy = reasonCopy('file')
    expect(copy.advice).toContain('把正文粘贴进来')
    expect(copy.advice).not.toContain('允许访问文件网址')
  })

  it('zh/en 两份词条同步', () => {
    setActiveLang('zh')
    for (const reason of STASH_BLOCK_REASONS) {
      const copy = reasonCopy(reason)
      expect(t(copy.title)).toBe(copy.title)
      expect(t(copy.advice)).toBe(copy.advice)
    }
    setActiveLang('en')
    for (const reason of STASH_BLOCK_REASONS) {
      const copy = reasonCopy(reason)
      expect(t(copy.title)).not.toBe(copy.title)
      expect(t(copy.advice)).not.toBe(copy.advice)
    }
    for (const key of SOURCE_SWITCH_COPY) expect(t(key)).not.toBe(key)
  })
})