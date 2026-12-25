import { describe, expect, it } from 'vitest'
import { buildTargetSnapshot, mergePlatformRows, PLATFORM_LIMITS } from '../src/lib/targets'

describe('buildTargetSnapshot', () => {
  it('keeps DSL platforms and drops CMS rows from the platform list', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [
        { id: 'zhihu', name: '知乎', isAuthenticated: true },
        { id: 'cms_wordpress_12345678', name: '我的博客', sourceType: 'cms', isAuthenticated: true },
      ],
      at: '2026-11-24T00:00:00.000Z',
    })
    expect(snapshot.platforms).toEqual([{ id: 'zhihu', name: '知乎', authenticated: true }])
    expect(snapshot.at).toBe('2026-11-24T00:00:00.000Z')
  })

  it('reports only whitelisted CMS metadata, never the password', () => {
    const snapshot = buildTargetSnapshot({
      cmsAccounts: [{
        id: 'cms_wordpress_12345678',
        type: 'wordpress',
        name: '我的博客',
        url: 'https://blog.example.com',
        username: 'me',
        connectionStatus: 'verified',
        password: 'secret',
      }],
    })
    expect(snapshot.cms).toEqual([{
      id: 'cms_wordpress_12345678',
      type: 'wordpress',
      name: '我的博客',
      url: 'https://blog.example.com',
      username: 'me',
      connected: true,
    }])
    expect(JSON.stringify(snapshot)).not.toContain('secret')
  })

  it('drops unsafe ids and unknown CMS protocols', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [{ id: '../etc/passwd', name: 'bad' }, { id: 'zhihu', name: '知乎' }],
      cmsAccounts: [{ id: 'cms_bad', type: 'ghost', name: 'bad' }],
    })
    expect(snapshot.platforms.map(p => p.id)).toEqual(['zhihu'])
    expect(snapshot.cms).toEqual([])
  })

  it('attaches platform limits and merges partial overrides over fallback', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [{ id: 'xiaohongshu', name: '小红书', isAuthenticated: true, limits: { titleMax: 30 } }],
    })
    expect(snapshot.platforms[0].limits).toEqual({ ...PLATFORM_LIMITS.xiaohongshu, titleMax: 30 })
  })

  it('keeps sanitized site limits without inventing platform limits', () => {
    const snapshot = buildTargetSnapshot({
      cmsAccounts: [{
        id: 'cms_blog', type: 'wordpress', name: '博客', connectionStatus: 'verified',
        limits: { titleMax: 80, bodyMax: 5000, bad: 1 },
      }],
    })
    expect(snapshot.cms[0].limits).toEqual({ titleMax: 80, bodyMax: 5000 })
  })

  it('dedupes ids and caps the hidden list', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [{ id: 'zhihu', name: 'a' }, { id: 'zhihu', name: 'b' }],
      hidden: ['zhihu', 'zhihu', 'weixin'],
    })
    expect(snapshot.platforms).toHaveLength(1)
    expect(snapshot.platforms[0].name).toBe('a')
    expect(snapshot.hidden).toEqual(['zhihu', 'weixin'])
  })
})

describe('mergePlatformRows', () => {
  it('lists every live adapter even when the cache predates it', () => {
    const rows = mergePlatformRows(
      [{ id: 'zhihu', name: '知乎' }, { id: 'sspai', name: '少数派' }],
      [{ id: 'zhihu', name: '知乎', isAuthenticated: true, username: 'me' }],
    )
    expect(rows.map(row => row.id)).toEqual(['zhihu', 'sspai'])
    expect(rows[0]).toMatchObject({ id: 'zhihu', isAuthenticated: true, username: 'me' })
    expect(rows[1]).toMatchObject({ name: '少数派', isAuthenticated: false })
  })

  it('drops cached adapters that no longer exist and keeps CMS rows', () => {
    const rows = mergePlatformRows(
      [{ id: 'zhihu', name: '知乎' }],
      [
        { id: 'zhihu', isAuthenticated: false },
        { id: 'gone', isAuthenticated: true },
        { id: 'cms_wordpress_12345678', name: '博客', sourceType: 'cms' },
      ],
    )
    expect(rows.map(row => row.id)).toEqual(['zhihu', 'cms_wordpress_12345678'])
  })
})
