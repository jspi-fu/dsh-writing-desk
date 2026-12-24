import { describe, expect, it, vi } from 'vitest'
import { handleStashMessage, type StashBridge, type StashDeps, type StashTab, type StashTabs } from '../src/background/stash'
import { watchActiveSource, type SourceWatcher } from '../src/background/source-watch'
import type { DeskCatalog } from '../src/bridge/client'

function catalogOf(items: DeskCatalog['items'] = {}): DeskCatalog {
  return { at: '2026-12-01T00:00:00.000Z', tags: [], urls: {}, items }
}

function bridgeOf(overrides: Partial<StashBridge> = {}): StashBridge {
  return {
    getCatalog: vi.fn(async () => catalogOf()),
    saveCapture: vi.fn(async () => ({ ok: true, operationId: 'cap-1', queued: true, dshActive: true })),
    saveTags: vi.fn(async () => ({ ok: true, queued: true })),
    ...overrides,
  }
}

function tabsOf(tab: StashTab | null, selection: unknown = null, article: unknown = null): StashTabs {
  return {
    get: vi.fn(async () => tab),
    queryActive: vi.fn(async () => (tab ? [tab] : [])),
    send: vi.fn(async (_tabId: number, message: Record<string, unknown>) => {
      const result = message.type === 'EXTRACT_SELECTION' ? selection : article
      if (result instanceof Error) throw result
      return result
    }),
  }
}

const PAGE_TAB: StashTab = { id: 1, windowId: 2, url: 'https://example.com/post', title: '示例文章' }

function depsOf(tabs: StashTabs, bridge: StashBridge = bridgeOf()): StashDeps {
  return { tabs, bridge }
}

describe('背景层:STASH_SAVE / STASH_TAGS', () => {
  it('STASH_SAVE 把 capture 回执的 dshActive 透传给侧栏', async () => {
    for (const dshActive of [true, false]) {
      const saveCapture = vi.fn(async () => ({
        ok: true,
        operationId: 'cap-1',
        queued: true,
        itemId: 'it_1',
        duplicate: false,
        replaced: false,
        dshActive,
      }))
      const response = await handleStashMessage(
        { type: 'STASH_SAVE', payload: { url: 'https://example.com/post', title: '标题', body: '正文', tags: ['参考'] } },
        depsOf(tabsOf(null), bridgeOf({ saveCapture })),
      ) as Record<string, unknown>

      expect(response).toMatchObject({ ok: true, queued: true, itemId: 'it_1', dshActive })
    }
  })

  it('STASH_SAVE 失败保留可直接复制的 Markdown', async () => {
    const saveCapture = vi.fn(async () => {
      throw new Error('本地助手没有回应')
    })
    const response = await handleStashMessage(
      { type: 'STASH_SAVE', payload: { url: 'https://example.com/post', title: '标题', body: '正文' } },
      depsOf(tabsOf(null), bridgeOf({ saveCapture })),
    ) as Record<string, unknown>

    expect(response.ok).toBe(false)
    expect(response.error).toBe('本地助手没有回应')
    expect(String(response.markdown)).toContain('# 标题')
    expect(String(response.markdown)).toContain('> https://example.com/post')
  })

  it('STASH_TAGS 只走 tags 窄通道,不重发正文', async () => {
    const saveTags = vi.fn(async () => ({ ok: true, queued: true }))
    const bridge = bridgeOf({ saveTags })
    const payload = { operationId: 'tags-1', url: 'https://example.com/post', tags: ['参考', 'AI'] }

    const response = await handleStashMessage({ type: 'STASH_TAGS', payload }, depsOf(tabsOf(null), bridge))

    expect(saveTags).toHaveBeenCalledWith(payload)
    expect(response).toEqual({ ok: true, queued: true })
    expect(bridge.saveCapture).not.toHaveBeenCalled()
  })
})

describe('背景层:STASH_EXTRACT 结构化原因', () => {
  it('chrome:// 直接给 restricted,不碰页面脚本', async () => {
    const tabs = tabsOf({ id: 1, windowId: 2, url: 'chrome://settings', title: '设置' })
    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabs)) as Record<string, unknown>

    expect(response).toMatchObject({ ok: false, reason: 'restricted' })
    expect(tabs.send).not.toHaveBeenCalled()
  })

  it('应用商店 → web-store,本地文件 → file', async () => {
    const store = tabsOf({ id: 1, windowId: 2, url: 'https://chromewebstore.google.com/detail/xyz', title: '商店' })
    const file = tabsOf({ id: 1, windowId: 2, url: 'file:///D:/note.md', title: '笔记' })

    expect(await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(store))).toMatchObject({ ok: false, reason: 'web-store' })
    expect(await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(file))).toMatchObject({ ok: false, reason: 'file' })
  })

  it('没有活动标签页 → empty', async () => {
    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabsOf(null))) as Record<string, unknown>
    expect(response).toMatchObject({ ok: false, reason: 'empty' })
  })

  it('提取脚本连不上 → no-permission', async () => {
    const unreachable = new Error('Could not establish connection. Receiving end does not exist.')
    const tabs = tabsOf(PAGE_TAB, null, unreachable)

    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabs)) as Record<string, unknown>

    expect(response).toMatchObject({ ok: false, reason: 'no-permission' })
    expect(String(response.error)).toContain('无法连接当前页提取脚本')
  })

  it('正文为空 → empty', async () => {
    const tabs = tabsOf(PAGE_TAB, null, { article: { markdown: '   ', title: '标题' } })
    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabs)) as Record<string, unknown>
    expect(response).toMatchObject({ ok: false, reason: 'empty' })
  })

  it('选区命中 → selection 条目,去掉与标题重复的首行', async () => {
    const tabs = tabsOf(PAGE_TAB, { article: { markdown: '# 示例文章\n\n选中的段落', title: '示例文章', url: PAGE_TAB.url } })
    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabs)) as Record<string, any>

    expect(response.ok).toBe(true)
    expect(response.entry).toMatchObject({ captureMethod: 'selection', body: '\n选中的段落', title: '示例文章' })
    expect(response.source).toEqual({ tabId: 1, windowId: 2, url: 'https://example.com/post' })
  })

  it('整页提取 → page 条目,站点名来自域名', async () => {
    const tabs = tabsOf(PAGE_TAB, null, { article: { markdown: '正文', title: '示例文章' } })
    const response = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(tabs)) as Record<string, any>

    expect(response.ok).toBe(true)
    expect(response.entry).toMatchObject({ captureMethod: 'page', siteName: 'example.com', url: 'https://example.com/post' })
  })

  it('正文超过 20000 字仍完整保留，超过 200000 字才截断', async () => {
    const longBody = '正'.repeat(50_000)
    const longTabs = tabsOf(PAGE_TAB, null, { article: { markdown: longBody, title: '长文' } })
    const longResponse = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(longTabs)) as Record<string, any>

    expect(longResponse.ok).toBe(true)
    expect(longResponse.entry.body).toBe(longBody)
    expect(longResponse.entry.truncated).toBe(false)

    const hugeTabs = tabsOf(PAGE_TAB, null, { article: { markdown: '长'.repeat(200_001), title: '超长文' } })
    const hugeResponse = await handleStashMessage({ type: 'STASH_EXTRACT' }, depsOf(hugeTabs)) as Record<string, any>

    expect(hugeResponse.entry.body.length).toBe(200_000)
    expect(hugeResponse.entry.truncated).toBe(true)
  })

  it('显式 tabId 用 tabs.get 而不是活动标签页', async () => {
    const tabs = tabsOf(PAGE_TAB, null, { article: { markdown: '正文', title: '示例文章' } })
    await handleStashMessage({ type: 'STASH_EXTRACT', payload: { tabId: 7 } }, depsOf(tabs))
    expect(tabs.get).toHaveBeenCalledWith(7)
    expect(tabs.queryActive).not.toHaveBeenCalled()
  })
})

describe('背景层:STASH_CATALOG', () => {
  it('目录不可用时回完整空目录(items 不塌成 undefined)', async () => {
    const getCatalog = vi.fn(async () => {
      throw new Error('本地助手没有回应')
    })
    const response = await handleStashMessage({ type: 'STASH_CATALOG' }, depsOf(tabsOf(null), bridgeOf({ getCatalog }))) as any

    expect(response.tags).toEqual([])
    expect(response.urls).toEqual({})
    expect(response.items).toEqual({})
    expect(typeof response.at).toBe('string')
  })

  it('目录可用时原样带回 items', async () => {
    const catalog = catalogOf({ 'https://example.com/post': { id: 'it_1', tags: ['参考'] } })
    const response = await handleStashMessage(
      { type: 'STASH_CATALOG' },
      depsOf(tabsOf(null), bridgeOf({ getCatalog: vi.fn(async () => catalog) })),
    ) as any

    expect(response.items).toEqual({ 'https://example.com/post': { id: 'it_1', tags: ['参考'] } })
  })
})

function makeEvent<T extends unknown[]>() {
  const listeners: Array<(...args: T) => void> = []
  return {
    addListener: (listener: (...args: T) => void) => {
      listeners.push(listener)
    },
    emit: (...args: T) => {
      for (const listener of listeners) listener(...args)
    },
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('背景层:切页广播', () => {
  it('切换标签页、页内跳转、窗口聚焦都广播当前页;后台标签页不广播', async () => {
    const onActivated = makeEvent<[{ tabId: number; windowId: number }]>()
    const onUpdated = makeEvent<[number, { url?: string }, { id?: number; url?: string; active?: boolean }]>()
    const onFocusChanged = makeEvent<[number]>()
    const onHistoryStateUpdated = makeEvent<[{ tabId: number; frameId: number; url: string }]>()
    const watcher: SourceWatcher = {
      tabs: {
        onActivated,
        onUpdated,
        get: vi.fn(async tabId => ({ id: tabId, url: `https://example.com/tab-${tabId}` })),
        queryActive: vi.fn(async windowId => [{ id: 9, url: `https://example.com/window-${windowId}` }]),
      },
      windows: { onFocusChanged },
      webNavigation: { onHistoryStateUpdated },
    }
    const broadcast = vi.fn()
    watchActiveSource(watcher, broadcast)

    onActivated.emit({ tabId: 3, windowId: 1 })
    await flush()
    expect(broadcast).toHaveBeenLastCalledWith({ tabId: 3, url: 'https://example.com/tab-3' })

    broadcast.mockClear()
    onUpdated.emit(3, { status: 'loading' }, { id: 3, url: 'https://example.com/tab-3', active: true })
    onUpdated.emit(4, { url: 'https://example.com/background' }, { id: 4, url: 'https://example.com/background', active: false })
    expect(broadcast).not.toHaveBeenCalled()

    onUpdated.emit(3, { url: 'https://example.com/next' }, { id: 3, url: 'https://example.com/next', active: true })
    expect(broadcast).toHaveBeenLastCalledWith({ tabId: 3, url: 'https://example.com/next' })

    broadcast.mockClear()
    onFocusChanged.emit(-1)
    await flush()
    expect(broadcast).not.toHaveBeenCalled()

    onFocusChanged.emit(2)
    await flush()
    expect(broadcast).toHaveBeenLastCalledWith({ tabId: 9, url: 'https://example.com/window-2' })
  })
})

function navWatcherOf(tab: { id?: number; url?: string; active?: boolean } | null) {
  const onHistoryStateUpdated = makeEvent<[{ tabId: number; frameId: number; url: string }]>()
  const watcher: SourceWatcher = {
    tabs: {
      onActivated: makeEvent<[{ tabId: number; windowId: number }]>(),
      onUpdated: makeEvent<[number, { url?: string }, { id?: number; url?: string; active?: boolean }]>(),
      get: vi.fn(async () => tab),
      queryActive: vi.fn(async () => (tab ? [tab] : [])),
    },
    windows: { onFocusChanged: makeEvent<[number]>() },
    webNavigation: { onHistoryStateUpdated },
  }
  const broadcast = vi.fn()
  watchActiveSource(watcher, broadcast)
  return { watcher, broadcast, emit: onHistoryStateUpdated.emit }
}

describe('背景层:页内路由广播', () => {
  const route = { tabId: 3, frameId: 0, url: 'https://example.com/next' }

  it('顶层文档的页内跳转按新地址广播', async () => {
    const nav = navWatcherOf({ id: 3, url: 'https://example.com/post', active: true })

    nav.emit(route)
    await flush()

    expect(nav.broadcast).toHaveBeenCalledTimes(1)
    expect(nav.broadcast).toHaveBeenCalledWith({ tabId: 3, url: 'https://example.com/next' })
  })

  it('iframe 内的历史变化不广播也不读标签页', async () => {
    const nav = navWatcherOf({ id: 3, url: 'https://example.com/post', active: true })

    nav.emit({ ...route, frameId: 7 })
    await flush()

    expect(nav.broadcast).not.toHaveBeenCalled()
    expect(nav.watcher.tabs.get).not.toHaveBeenCalled()
  })

  it('非 http(s) 页面不广播', async () => {
    const nav = navWatcherOf({ id: 3, url: 'chrome://settings', active: true })

    nav.emit({ tabId: 3, frameId: 0, url: 'chrome://settings/privacy' })
    nav.emit({ tabId: 3, frameId: 0, url: 'file:///D:/note.md' })
    nav.emit({ tabId: 3, frameId: 0, url: 'about:blank' })
    await flush()

    expect(nav.broadcast).not.toHaveBeenCalled()
    expect(nav.watcher.tabs.get).not.toHaveBeenCalled()
  })

  it('后台标签页的页内跳转不广播', async () => {
    const nav = navWatcherOf({ id: 3, url: 'https://example.com/post', active: false })

    nav.emit(route)
    await flush()

    expect(nav.broadcast).not.toHaveBeenCalled()
  })

  it('标签页取不到时不广播', async () => {
    const nav = navWatcherOf(null)

    nav.emit(route)
    await flush()

    expect(nav.broadcast).not.toHaveBeenCalled()
  })
})