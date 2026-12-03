import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { performSync } from '../src/background/sync-service'

vi.mock('../src/adapters', () => ({
  syncToMultiplePlatforms: vi.fn(async (platforms: string[], _article: unknown, callbacks: any) => {
    for (const platform of platforms) {
      callbacks.onResult({ platform, success: true, postUrl: `https://example.com/${platform}` })
    }
  }),
  getAllPlatformMetas: vi.fn(() => [{ id: 'zhihu', name: '知乎' }]),
  getPlatformPreprocessConfigs: vi.fn(() => ({ zhihu: {} })),
}))

vi.mock('@wechatsync/core', () => ({
  DEFAULT_PREPROCESS_CONFIG: {},
  markdownToHtml: vi.fn((markdown: string) => markdown),
}))

const chromeApi = (global as any).chrome
const article = { title: '测试', markdown: '# 正文', html: '<h1>正文</h1>' }
const platformContents = { zhihu: { html: '<h1>处理后的正文</h1>', markdown: '# 处理后的正文' } }

function mockTabs(tabs: Array<{ id: number; url?: string }>) {
  chromeApi.tabs.query.mockImplementation(async (query: { active?: boolean }) =>
    query.active ? tabs.slice(0, 1) : tabs
  )
}

function mockTemporaryTab(response?: unknown) {
  chromeApi.windows.create.mockResolvedValue({ id: 10, tabs: [{ id: 99 }] })
  chromeApi.tabs.onUpdated.addListener.mockImplementation((listener: (id: number, info: any) => void) => {
    listener(99, { status: 'complete' })
  })
  chromeApi.tabs.sendMessage.mockImplementation(async (tabId: number) => {
    if (tabId === 99) return response
    throw new Error(`unexpected tab ${tabId}`)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  chromeApi.action = {
    setBadgeText: vi.fn(async () => {}),
    setBadgeBackgroundColor: vi.fn(async () => {}),
  }
  chromeApi.windows = {
    create: vi.fn(),
    remove: vi.fn(async () => {}),
  }
  chromeApi.tabs.onUpdated = {
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('performSync DOM preprocessing bounds', () => {
  it('只向最多四个候选 tab 发送预处理消息，然后回退到临时 tab', async () => {
    mockTabs(Array.from({ length: 6 }, (_, index) => ({ id: index + 1, url: 'https://example.com' })))
    chromeApi.tabs.sendMessage.mockImplementation((tabId: number) =>
      tabId === 99 ? Promise.resolve({ platformContents }) : new Promise(() => {})
    )
    chromeApi.windows.create.mockResolvedValue({ id: 10, tabs: [{ id: 99 }] })
    chromeApi.tabs.onUpdated.addListener.mockImplementation((listener: (id: number, info: any) => void) => {
      listener(99, { status: 'complete' })
    })

    const syncPromise = performSync(article, ['zhihu'])
    await vi.advanceTimersByTimeAsync(0)
    expect(chromeApi.tabs.sendMessage.mock.calls.map(([tabId]) => tabId)).toEqual([1])

    for (let index = 0; index < 4; index += 1) {
      await vi.advanceTimersByTimeAsync(3000)
    }

    expect(chromeApi.tabs.sendMessage.mock.calls.map(([tabId]) => tabId)).toEqual([1, 2, 3, 4, 99])
    await expect(syncPromise).resolves.toMatchObject({
      results: [{ platform: 'zhihu', success: true }],
    })
  })

  it('候选 tab 超时后继续尝试下一个 tab', async () => {
    mockTabs([
      { id: 1, url: 'https://example.com/1' },
      { id: 2, url: 'https://example.com/2' },
    ])
    chromeApi.tabs.sendMessage.mockImplementation((tabId: number) =>
      tabId === 2 ? Promise.resolve({ platformContents }) : new Promise(() => {})
    )

    const syncPromise = performSync(article, ['zhihu'])
    await vi.advanceTimersByTimeAsync(0)
    expect(chromeApi.tabs.sendMessage.mock.calls.map(([tabId]) => tabId)).toEqual([1])

    await vi.advanceTimersByTimeAsync(3000)

    expect(chromeApi.tabs.sendMessage.mock.calls.map(([tabId]) => tabId)).toEqual([1, 2])
    expect(chromeApi.windows.create).not.toHaveBeenCalled()
    await expect(syncPromise).resolves.toMatchObject({
      results: [{ platform: 'zhihu', success: true }],
    })
  })

  it('临时 tab 消息超时后清理窗口并继续投递', async () => {
    mockTabs([])
    mockTemporaryTab()
    chromeApi.tabs.sendMessage.mockImplementation(() => new Promise(() => {}))

    const syncPromise = performSync(article, ['zhihu'])
    await vi.advanceTimersByTimeAsync(0)
    expect(chromeApi.tabs.sendMessage.mock.calls.map(([tabId]) => tabId)).toEqual([99])

    await vi.advanceTimersByTimeAsync(3000)

    expect(chromeApi.windows.remove).toHaveBeenCalledWith(10)
    await expect(syncPromise).resolves.toMatchObject({
      results: [{ platform: 'zhihu', success: true }],
    })
  })
})
