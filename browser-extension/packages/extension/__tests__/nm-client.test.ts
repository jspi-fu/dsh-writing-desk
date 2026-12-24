import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeClient } from '../src/bridge/client'
import { performSync } from '../src/background/sync-service'

const chromeMock = (global as any).chrome as Record<string, any>

vi.mock('../src/background/sync-service', () => ({
  generateSyncId: () => 'sync-test-1',
  performSync: vi.fn(async () => ({
    results: [
      { platform: 'zhihu', success: true, postUrl: 'https://zhuanlan.zhihu.com/p/1/edit' },
      { platform: 'juejin', success: false, error: '未登录' },
    ],
    syncId: 'sync-test-1',
  })),
}))

type NativeHandler = (request: any, callback: (response?: any) => void) => void

const sendNativeMessage = vi.fn<NativeHandler>()
let activePort: any = null

function makePort() {
  const port: any = {
    onMessage: { addListener: vi.fn((fn: (message: unknown) => void) => { port.emit = fn }) },
    onDisconnect: { addListener: vi.fn((fn: () => void) => { port.die = fn }) },
    disconnect: vi.fn(),
    postMessage: vi.fn(message => {
      if (message.method === 'connect') port.emit({ ok: true, connected: true })
    }),
    emit: undefined,
    die: undefined,
  }
  return port
}

const clients: BridgeClient[] = []

function makeBridge(): BridgeClient {
  const client = new BridgeClient({
    host: {
      sendNativeMessage: (hostName, message, callback) =>
        chromeMock.runtime.sendNativeMessage(hostName, message, callback),
      connectNative: (hostName: string) => chromeMock.runtime.connectNative(hostName),
      lastError: () => chromeMock.runtime.lastError?.message,
    },
  })
  clients.push(client)
  return client
}

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.setBackgroundActive(false)
    client.setActivelyWatched(false)
    client.setActivelyWatched(false)
  }
  vi.useRealTimers()
})

const TASK_META = {
  operationId: 'pub-1',
  itemId: 'it_1',
  title: '工作台的稿子',
  platforms: ['zhihu', 'juejin'],
  article: { shards: 1 },
  images: [{ ref: 'images/cover.png', mime: 'image/png', shards: 1 }],
}
const ARTICLE_MD = '# 正文标题\n\n![封面](images/cover.png)\n\n正文'
const ARTICLE_B64 = Buffer.from(ARTICLE_MD, 'utf8').toString('base64')
const IMAGE_B64 = Buffer.from('PNGDATA', 'utf8').toString('base64')

let lastReceipt: any = null

function createResponder(options: { failFirstContent?: boolean } = {}): NativeHandler {
  const claimed = new Set<string>()
  let contentCalls = 0
  let failInjected = false
  const handler: NativeHandler = (request, callback) => {
    const { method, params } = request
    if (method === 'tasks') {
      return callback({ ok: true, tasks: claimed.size === 0 ? [TASK_META] : [] })
    }
    if (method === 'status') return callback({ ok: true, version: 1, dshActive: true })
    if (method === 'claim') {
      claimed.add(params.operationId)
      return callback({ ok: true, task: TASK_META })
    }
    if (method === 'content') {
      if (options.failFirstContent && !failInjected) {
        failInjected = true
        return
      }
      contentCalls += 1
      const b64 = params.name === 'article' ? ARTICLE_B64 : IMAGE_B64
      return callback({ ok: true, name: params.name, shard: params.shard, shards: 1, data: b64 })
    }
    if (method === 'receipt') {
      lastReceipt = request.params.payload
      return callback({ ok: true })
    }
    if (method === 'catalog') return callback({ ok: true, at: '2026-11-20T00:00:00.000Z', tags: ['参考'], urls: { 'https://a': 'it_a' } })
    return callback({ ok: false, error: `unexpected method ${method}` })
  }
  return handler
}

function install(handler: NativeHandler) {
  sendNativeMessage.mockImplementation((_extensionId: string, request: any, callback: (response?: any) => void) => {
    handler(request, callback)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  lastReceipt = null
  activePort = null
  sendNativeMessage.mockReset()
  chromeMock.runtime.sendNativeMessage = sendNativeMessage
  chromeMock.runtime.connectNative = vi.fn(() => {
    activePort = makePort()
    return activePort
  })
  chromeMock.runtime.lastError = undefined
  chromeMock.runtime.sendMessage = vi.fn(() => Promise.resolve({}))
  chromeMock.runtime.getContexts = undefined
  chromeMock.windows = {
    getCurrent: vi.fn(async () => ({ left: 0, top: 0, width: 800, height: 600 })),
    create: vi.fn(async () => ({})),
  }
  chromeMock.storage.local.get = vi.fn(async () => ({}))
  chromeMock.storage.local.set = vi.fn(async () => {})
  chromeMock.storage.local.remove = vi.fn(async () => {})
})

describe('NM client:任务下发', () => {
  it('tasks → claim → 分片拉取组装 → performSync → receipt,正文与图片完整还原', async () => {
    install(createResponder())
    await makeBridge().processPendingTasks()

    expect(lastReceipt).not.toBeNull()
    expect(lastReceipt.operationId).toBe('pub-1')
    expect(lastReceipt.itemId).toBe('it_1')
    expect(lastReceipt.results).toEqual([
      { platform: 'zhihu', ok: true, url: 'https://zhuanlan.zhihu.com/p/1/edit' },
      { platform: 'juejin', ok: false, error: '未登录' },
    ])
    const article = (performSync as any).mock.calls[0][0]
    expect(article.markdown).toContain('# 正文标题')
    expect(article.markdown).toContain('data:image/png;base64,UE5HREFUQQ==')
    expect(article.markdown).not.toContain('(images/cover.png)')
    expect(chromeMock.windows.create).not.toHaveBeenCalled()
  })

  it('已打开的侧栏收到 /dispatch 导航与任务已排队消息', async () => {
    chromeMock.runtime.getContexts = vi.fn(async () => ([
      { contextType: 'SIDE_PANEL', documentUrl: 'chrome-extension://abc/src/popup/index.html' },
    ]))
    install(createResponder())
    await makeBridge().processPendingTasks()

    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({ type: 'PANEL_NAVIGATE', path: '/dispatch' })
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({ type: 'SYNC_TASK_QUEUED' })
    expect(chromeMock.windows.create).not.toHaveBeenCalled()
  })

  it('单分片失败自动重试,重试成功后任务继续', async () => {
    const responder = createResponder()
    let failedOnce = false
    install((request, callback) => {
      if (request.method === 'content' && !failedOnce) {
        failedOnce = true
        chromeMock.runtime.lastError = { message: 'Native host has exited' }
        callback(undefined)
        chromeMock.runtime.lastError = undefined
        return
      }
      responder(request, callback)
    })
    await makeBridge().processPendingTasks()
    expect(failedOnce).toBe(true)
    expect(lastReceipt).not.toBeNull()
  })
})

describe('NM client:长端口', () => {
  it('后台幂等持有NM连接，未开侧栏和侧栏归零均不关闭', () => {
    vi.useFakeTimers()
    const client = makeBridge()
    client.setBackgroundActive(true)
    client.setBackgroundActive(true)
    expect(chromeMock.runtime.connectNative).toHaveBeenCalledTimes(1)
    activePort.emit({ ok: true, connected: true, dshActive: true })
    expect(client.isConnected()).toBe(true)
    client.setActivelyWatched(true)
    client.setActivelyWatched(false)
    client.setActivelyWatched(false)
    expect(activePort.disconnect).not.toHaveBeenCalled()
    activePort.die()
    vi.advanceTimersByTime(5000)
    expect(chromeMock.runtime.connectNative).toHaveBeenCalledTimes(2)
    client.setBackgroundActive(false)
    vi.useRealTimers()
  })

  it('watch 引用计数:首次打开连接端口并发 connect 握手,归零断开', () => {
    const client = makeBridge()
    client.setActivelyWatched(true)
    expect(chromeMock.runtime.connectNative).toHaveBeenCalledWith('app.dswritesync.plugin')
    expect(activePort.postMessage).toHaveBeenCalledWith({ method: 'connect' })
    client.setActivelyWatched(true)
    expect(chromeMock.runtime.connectNative).toHaveBeenCalledTimes(1)
    client.setActivelyWatched(false)
    client.setActivelyWatched(false)
    expect(activePort.disconnect).toHaveBeenCalledTimes(1)
    expect(client.isConnected()).toBe(false)
  })

  it('task-available 事件触发任务拉取,capture-result 转发为运行时消息', async () => {
    install(createResponder())
    const client = makeBridge()
    client.setActivelyWatched(true)
    expect(typeof activePort.emit).toBe('function')

    activePort.emit({ event: 'task-available' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(sendNativeMessage.mock.calls.some(call => call[1]?.method === 'tasks')).toBe(true)

    activePort.emit({ event: 'capture-result', payload: { operationId: 'cap-1', ok: true, itemId: 'it_x' } })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'BRIDGE_CAPTURE_RESULT',
      payload: { operationId: 'cap-1', ok: true, itemId: 'it_x' },
    })

    activePort.die()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(client.isConnected()).toBe(false)
    client.setActivelyWatched(false)
  })
})

describe('NM client:未配对路径', () => {
  it('sendNativeMessage 通道错误 → 状态未配对并带可读错误,收录抛错走降级', async () => {
    install((_request, callback) => {
      chromeMock.runtime.lastError = { message: 'Error when communicating with the native messaging host.' }
      callback(undefined)
      chromeMock.runtime.lastError = undefined
    })
    const client = makeBridge()
    const status = await client.getStatus()
    expect(status.paired).toBe(false)
    expect(status.lastError).toContain('未配对')

    await expect(client.saveCapture({
      url: 'https://example.com/a', title: 't', body: 'b',
    })).rejects.toThrow(/未配对/)
  })

  it('助手回错误 JSON(node 缺失)→ 错误原文透出', async () => {
    install((_request, callback) => {
      callback({ ok: false, error: 'Node.js not found in PATH. Install Node.js, then restart DSH and reload the extension.' })
    })
    const status = await makeBridge().getStatus()
    expect(status.paired).toBe(false)
    expect(status.lastError).toContain('Node.js not found')
  })

  it('配对可用但 DSH 没跑:saveCapture 仍成功,dshActive=false', async () => {
    install((request, callback) => {
      if (request.method === 'capture') {
        return callback({ ok: true, operationId: request.params.operationId, queued: true, dshActive: false })
      }
      callback({ ok: false, error: `unexpected method ${request.method}` })
    })
    const result = await makeBridge().saveCapture({ url: 'https://example.com/a', title: 't', body: 'b' })
    expect(result.ok).toBe(true)
    expect(result.queued).toBe(true)
    expect(result.dshActive).toBe(false)
  })
})

describe('NM client:目录', () => {
  it('getCatalog 规范化助手回包', async () => {
    install((request, callback) => {
      if (request.method === 'catalog') {
        return callback({ ok: true, at: '2026-11-20T00:00:00.000Z', tags: ['参考', 42], urls: { 'https://a': 'it_a', bad: 1 } })
      }
      callback({ ok: false, error: 'unexpected' })
    })
    const catalog = await makeBridge().getCatalog()
    expect(catalog.tags).toEqual(['参考'])
    expect(catalog.urls).toEqual({ 'https://a': 'it_a' })
  })

  it('getCatalog 解析 items,坏条目丢弃,urls/tags 保留', async () => {
    install((request, callback) => {
      if (request.method === 'catalog') {
        return callback({
          ok: true,
          at: '2026-12-01T00:00:00.000Z',
          tags: ['参考'],
          urls: { 'https://a': 'it_a' },
          items: {
            'https://a': { id: 'it_a', tags: ['参考', 42] },
            bad: { tags: ['没有 id'] },
          },
        })
      }
      callback({ ok: false, error: 'unexpected' })
    })
    const catalog = await makeBridge().getCatalog()
    expect(catalog.items).toEqual({ 'https://a': { id: 'it_a', tags: ['参考'] } })
    expect(catalog.urls).toEqual({ 'https://a': 'it_a' })
    expect(catalog.tags).toEqual(['参考'])
  })

  it('缺少 items 时归一为空表', async () => {
    install((request, callback) => {
      if (request.method === 'catalog') {
        return callback({ ok: true, at: '2026-12-01T00:00:00.000Z', tags: [], urls: {} })
      }
      callback({ ok: false, error: 'unexpected' })
    })
    const catalog = await makeBridge().getCatalog()
    expect(catalog.items).toEqual({})
  })
})

describe('NM client:标签窄通道', () => {
  it('saveTags 走 tags 方法,参数形状固定,回 ok/queued', async () => {
    install((request, callback) => {
      if (request.method === 'tags') return callback({ ok: true, queued: true })
      callback({ ok: false, error: `unexpected method ${request.method}` })
    })
    const client = makeBridge()

    const result = await client.saveTags({ operationId: 'tags-1', url: 'https://a/p', tags: ['参考'] })

    expect(result).toEqual({ ok: true, queued: true })
    expect(sendNativeMessage).toHaveBeenCalledWith(
      'app.dswritesync.plugin',
      { method: 'tags', params: { operationId: 'tags-1', url: 'https://a/p', tags: ['参考'] } },
      expect.any(Function),
    )
  })
})

describe('NM client:目录推送', () => {
  it('catalog-changed 未经请求的推送 → 广播 STASH_CATALOG_CHANGED', async () => {
    const client = makeBridge()
    client.setActivelyWatched(true)

    activePort.emit({ event: 'catalog-changed', at: '2026-12-01T00:00:00.000Z' })
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'STASH_CATALOG_CHANGED',
      payload: { at: '2026-12-01T00:00:00.000Z' },
    })
    client.setActivelyWatched(false)
  })
})
