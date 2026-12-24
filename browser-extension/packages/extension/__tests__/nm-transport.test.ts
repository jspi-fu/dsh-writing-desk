import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeTransport, type NativeMessagingHost } from '../src/bridge/transport'

const chromeMock = (global as any).chrome as Record<string, any>

type NativeHandler = (request: any, callback: (response?: any) => void) => void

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

function makeHost(handler: NativeHandler = () => {}) {
  return {
    sendNativeMessage: vi.fn((_hostName: string, request: any, callback: (response?: any) => void) => {
      handler(request, callback)
    }),
    connectNative: vi.fn((_hostName: string) => {
      activePort = makePort()
      return activePort
    }),
    lastError: () => chromeMock.runtime.lastError?.message,
  }
}

const transports: NativeTransport[] = []

function makeTransport(host: NativeMessagingHost): NativeTransport {
  const transport = new NativeTransport(host)
  transports.push(transport)
  return transport
}

afterEach(() => {
  for (const transport of transports.splice(0)) {
    transport.setBackgroundActive(false)
    transport.setWatched(false)
    transport.setWatched(false)
  }
  vi.useRealTimers()
})

describe('NM transport:短请求', () => {
  it('15s 无回应:按超时拒绝,lastError 可读;迟到的响应不再改写状态', async () => {
    vi.useFakeTimers()
    const callbacks: Array<(response?: any) => void> = []
    const transport = makeTransport(makeHost((_request, callback) => {
      callbacks.push(callback)
    }))
    const pending = transport.request('status')
    const assertion = expect(pending).rejects.toThrow('本地助手没有回应(超时)')
    vi.advanceTimersByTime(15_000)
    await assertion
    expect(transport.getLastError()).toContain('超时')
    callbacks[0]?.({ ok: true })
    expect(transport.getLastError()).toContain('超时')
  })

  it('助手回错误 JSON:error 原文透出并记账', async () => {
    const transport = makeTransport(makeHost((_request, callback) => {
      callback({ ok: false, error: 'Node.js not found' })
    }))
    await expect(transport.request('status')).rejects.toThrow('Node.js not found')
    expect(transport.getLastError()).toBe('Node.js not found')
  })

  it('成功响应清空 lastError 并记账 dshActive', async () => {
    const transport = makeTransport(makeHost((_request, callback) => {
      callback({ ok: true, dshActive: true })
    }))
    await transport.request('status')
    expect(transport.getLastError()).toBeNull()
    expect((await transport.getStatus()).dshActive).toBe(true)
  })
})

describe('NM transport:长端口', () => {
  it('后台持有时侧栏关闭不误断，挑战逐条回应，不响应的端口9秒自愈', () => {
    vi.useFakeTimers()
    const host = makeHost()
    const transport = makeTransport(host)
    transport.setBackgroundActive(true)
    const port = activePort
    transport.setWatched(true)
    transport.setWatched(false)
    expect(port.disconnect).not.toHaveBeenCalled()
    for (let i = 0; i < 24; i++) {
      vi.advanceTimersByTime(3000)
      port.emit({ event: 'heartbeat', dshActive: true, challenge: `challenge-${i}` })
      expect(port.postMessage).toHaveBeenLastCalledWith({ method: 'heartbeat', params: { challenge: `challenge-${i}` } })
    }
    expect(transport.isConnected()).toBe(true)
    vi.advanceTimersByTime(9000)
    expect(port.disconnect).toHaveBeenCalledTimes(1)
    expect(host.connectNative).toHaveBeenCalledTimes(2)
    const replacement = activePort
    port.die()
    port.emit({ event: 'heartbeat', challenge: 'stale' })
    expect(transport.isConnected()).toBe(true)
    expect(activePort).toBe(replacement)
  })

  it('同步连接异常也在5秒内重试，未握手端口不冒充已连接', () => {
    vi.useFakeTimers()
    const host = makeHost()
    host.connectNative.mockImplementationOnce(() => { throw new Error('unavailable') })
    const transport = makeTransport(host)
    transport.setBackgroundActive(true)
    expect(transport.isConnected()).toBe(false)
    vi.advanceTimersByTime(5000)
    expect(host.connectNative).toHaveBeenCalledTimes(2)
    expect(transport.isConnected()).toBe(true)
    transport.setBackgroundActive(false)
    const pending = makePort()
    pending.postMessage.mockImplementation(() => {})
    host.connectNative.mockReturnValue(pending)
    transport.setBackgroundActive(true)
    expect(transport.isConnected()).toBe(false)
    pending.emit({ event: 'task-available' })
    pending.emit({ ok: true, connected: true })
    expect(transport.isConnected()).toBe(true)
  })

  it('connect 握手帧 + watch 引用计数归零断开', () => {
    const host = makeHost()
    const transport = makeTransport(host)
    transport.setWatched(true)
    expect(host.connectNative).toHaveBeenCalledTimes(1)
    expect(host.connectNative).toHaveBeenCalledWith('app.dswritesync.plugin')
    expect(activePort.postMessage).toHaveBeenCalledWith({ method: 'connect' })
    transport.setWatched(true)
    expect(host.connectNative).toHaveBeenCalledTimes(1)
    transport.setWatched(false)
    transport.setWatched(false)
    expect(activePort.disconnect).toHaveBeenCalledTimes(1)
    expect(transport.isConnected()).toBe(false)
  })

  it('watchers 未归零时断线 5s 重连;setWatched(false) 取消重连', () => {
    vi.useFakeTimers()
    const host = makeHost()
    const transport = makeTransport(host)
    transport.setWatched(true)
    activePort.die()
    expect(transport.isConnected()).toBe(false)
    vi.advanceTimersByTime(5_000)
    expect(host.connectNative).toHaveBeenCalledTimes(2)
    activePort.die()
    transport.setWatched(false)
    vi.advanceTimersByTime(60_000)
    expect(host.connectNative).toHaveBeenCalledTimes(2)
    expect(transport.isConnected()).toBe(false)
  })

  it('task-available 触发订阅者,capture-result 转发 payload,心跳与坏帧被忽略', () => {
    const host = makeHost()
    const transport = makeTransport(host)
    const onTasks = vi.fn()
    const onResult = vi.fn()
    transport.onTaskAvailable(onTasks)
    transport.onCaptureResult(onResult)
    transport.setWatched(true)
    activePort.emit({ event: 'task-available' })
    expect(onTasks).toHaveBeenCalledTimes(1)
    activePort.emit({ event: 'capture-result', payload: { operationId: 'cap-1', ok: true } })
    expect(onResult).toHaveBeenCalledWith({ operationId: 'cap-1', ok: true })
    activePort.emit({ event: 'heartbeat' })
    activePort.emit('garbage')
    expect(onTasks).toHaveBeenCalledTimes(1)
    expect(onResult).toHaveBeenCalledTimes(1)
  })

  it('catalog-changed 推送帧:订阅者拿到 at 原文,缺 at 时为空串', () => {
    const host = makeHost()
    const transport = makeTransport(host)
    const onCatalogChanged = vi.fn()
    transport.onCatalogChanged(onCatalogChanged)
    transport.setWatched(true)

    activePort.emit({ event: 'catalog-changed', at: '2026-12-01T00:00:00.000Z' })
    expect(onCatalogChanged).toHaveBeenCalledWith('2026-12-01T00:00:00.000Z')

    activePort.emit({ event: 'catalog-changed' })
    expect(onCatalogChanged).toHaveBeenLastCalledWith('')
  })

  it('未握手端口上的目录推送被忽略', () => {
    const host = makeHost()
    const transport = makeTransport(host)
    const onCatalogChanged = vi.fn()
    transport.onCatalogChanged(onCatalogChanged)
    const pending = makePort()
    pending.postMessage.mockImplementation(() => {})
    host.connectNative.mockReturnValue(pending)
    transport.setWatched(true)

    pending.emit({ event: 'catalog-changed', at: '2026-12-01T00:00:00.000Z' })

    expect(onCatalogChanged).not.toHaveBeenCalled()
  })

  it('心跳帧携带 dshActive:端口开着也能更新宿主活性,getStatus 不再吃旧值', async () => {
    const host = makeHost()
    const transport = makeTransport(host)
    transport.setWatched(true)
    activePort.emit({ event: 'heartbeat', dshActive: true })
    const status = await transport.getStatus()
    expect(status.dshActive).toBe(true)
    activePort.emit({ event: 'heartbeat', dshActive: false })
    expect((await transport.getStatus()).dshActive).toBe(false)
    activePort.emit({ event: 'heartbeat' })
    expect((await transport.getStatus()).dshActive).toBe(false)
  })
})

describe('NM transport:getStatus', () => {
  it('端口开着:直接已配对,不发短请求', async () => {
    const host = makeHost()
    const transport = makeTransport(host)
    transport.setWatched(true)
    const status = await transport.getStatus()
    expect(status).toEqual({ paired: true, connected: true, dshActive: false, lastError: null })
    expect(host.sendNativeMessage).not.toHaveBeenCalled()
  })

  it('端口未开:短请求探测,5s 内缓存复用,过期重探', async () => {
    vi.useFakeTimers()
    const host = makeHost((_request, callback) => {
      callback({ ok: true, dshActive: true })
    })
    const transport = makeTransport(host)
    const first = await transport.getStatus()
    expect(first).toEqual({ paired: true, connected: false, dshActive: true, lastError: null })
    await transport.getStatus()
    expect(host.sendNativeMessage).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5_000)
    await transport.getStatus()
    expect(host.sendNativeMessage).toHaveBeenCalledTimes(2)
  })
})
