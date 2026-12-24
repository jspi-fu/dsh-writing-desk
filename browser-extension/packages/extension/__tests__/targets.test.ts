import { describe, expect, it } from 'vitest'
import { buildTargetSnapshot, mergePlatformRows } from '../src/lib/targets'
import { XIAOHONGSHU_LIMITS } from '../../core/src/adapters/platforms/private/xiaohongshu'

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

  it('keeps non-CMS site connection rows but still drops unsafe ids', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [{ id: '../etc/passwd', name: 'bad' }, { id: 'zhihu', name: '知乎' }],
      connections: [{ id: 'cms_bad', type: 'ghost', name: 'bad' }],
    })
    expect(snapshot.platforms.map(p => p.id)).toEqual(['zhihu'])
    expect(snapshot.cms).toEqual([])
    expect(snapshot.connections).toEqual([{ id: 'cms_bad', type: 'ghost', name: 'bad', url: '', username: '', connected: false }])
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

  it('attaches adapter limits to platform rows and site connection limits pass through', () => {
    const snapshot = buildTargetSnapshot({
      platforms: [{ id: 'xiaohongshu', name: '小红书', isAuthenticated: true }],
      cmsAccounts: [{ id: 'cms_blog', type: 'wordpress', name: '博客', limits: { titleMax: 80, bodyMax: 5000 } }],
      connections: [{ id: 'cms_notes', type: 'drupal', name: '笔记', connected: true, limits: { bodyMax: 3000 } }],
    })
    expect(snapshot.platforms[0].limits).toEqual(XIAOHONGSHU_LIMITS)
    expect(snapshot.cms[0].limits).toEqual({ titleMax: 80, bodyMax: 5000 })
    expect(snapshot.connections).toEqual([{ id: 'cms_notes', type: 'drupal', name: '笔记', url: '', username: '', connected: true, limits: { bodyMax: 3000 } }])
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
