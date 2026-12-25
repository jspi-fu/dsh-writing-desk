import { vi, beforeEach } from 'vitest'

const mockStorage: Record<string, any> = {}

const chromeMock = {
  runtime: {
    sendMessage: vi.fn(),
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    getURL: vi.fn((path: string) => `chrome-extension://mock-id/${path}`),
  },
  storage: {
    local: {
      get: vi.fn((keys: string | string[]) => {
        if (typeof keys === 'string') {
          return Promise.resolve({ [keys]: mockStorage[keys] })
        }
        const result: Record<string, any> = {}
        keys.forEach(key => {
          result[key] = mockStorage[key]
        })
        return Promise.resolve(result)
      }),
      set: vi.fn((items: Record<string, any>) => {
        Object.assign(mockStorage, items)
        return Promise.resolve()
      }),
      remove: vi.fn((keys: string | string[]) => {
        const keysArray = typeof keys === 'string' ? [keys] : keys
        keysArray.forEach(key => delete mockStorage[key])
        return Promise.resolve()
      }),
    },
  },
  tabs: {
    query: vi.fn(),
    create: vi.fn(),
    sendMessage: vi.fn(),
  },
}

;(global as any).chrome = chromeMock

interface MockPlatformMeta {
  id: string
  name: string
  icon: string
  homepage: string
}

interface MockAdapter {
  checkAuth: ReturnType<typeof vi.fn>
  publish?: ReturnType<typeof vi.fn>
  init?: ReturnType<typeof vi.fn>
  meta?: MockPlatformMeta
}

const mockAdapterRegistry = {
  metas: [] as MockPlatformMeta[],
  adapters: {} as Record<string, MockAdapter>,
  runtime: null as any,
}

vi.mock('@wechatsync/core', () => ({
  markdownToHtml: vi.fn((markdown: string) => markdown.replace(/\n/g, '<br>')),
  WEIXIN_LIMITS: { titleMax: 64, bodyMax: 30000, digestMax: 120, coverTextMax: 40, coverRatios: [2.35, 1] },
  XIAOHONGSHU_LIMITS: { titleMax: 20, bodyMax: 1000, tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [0.75] },
  adapterRegistry: {
    setRuntime: vi.fn((runtime: any) => {
      mockAdapterRegistry.runtime = runtime
    }),
    register: vi.fn(),
    getAllMeta: vi.fn(() => mockAdapterRegistry.metas),
    get: vi.fn(async (platformId: string) => {
      const adapter = mockAdapterRegistry.adapters[platformId]
      if (adapter) {
        return {
          ...adapter,
          init: adapter.init || vi.fn().mockResolvedValue(undefined),
          meta: mockAdapterRegistry.metas.find(m => m.id === platformId),
        }
      }
      return null
    }),
  },
}))

vi.mock('../src/runtime/extension', () => ({
  createExtensionRuntime: vi.fn(() => ({
    fetch: vi.fn(),
    uploadImage: vi.fn(),
    getCookies: vi.fn(),
  })),
}))

vi.mock('../src/lib/logger', () => ({
  createLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}))

export { chromeMock, mockStorage, mockAdapterRegistry }

beforeEach(() => {
  vi.clearAllMocks()
  Object.keys(mockStorage).forEach(key => delete mockStorage[key])
})
