import { createLogger } from '../lib/logger'
import { t } from '../lib/i18n'
import { HOST_NAME } from './protocol'

const logger = createLogger('NMTransport')

const REQUEST_TIMEOUT_MS = 15_000
const STATUS_CACHE_MS = 5_000
const PORT_RETRY_MS = 5_000
const PORT_HEARTBEAT_MS = 9_000

export interface BridgeStatus {
  paired: boolean
  connected: boolean
  dshActive: boolean
  lastError: string | null
}

export interface NativeMessagingHost {
  sendNativeMessage(
    hostName: string,
    message: Record<string, unknown>,
    callback: (response?: unknown) => void,
  ): void
  connectNative(hostName: string): chrome.runtime.Port
  lastError(): string | undefined
}

export const chromeNativeMessagingHost: NativeMessagingHost = {
  sendNativeMessage(hostName, message, callback) {
    chrome.runtime.sendNativeMessage(hostName, message, callback)
  },
  connectNative(hostName) {
    return chrome.runtime.connectNative(hostName)
  },
  lastError() {
    return chrome.runtime.lastError?.message
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nativeErrorText(message: string): string {
  if (/Error when communicating with the native messaging host/i.test(message)) {
    return t('未配对：本地助手未注册或 Node.js 缺失，重启一次 DeepSeek Harness')
  }
  if (/Native host has exited/i.test(message)) {
    return t('本地助手中途退出，请查看投递箱目录里的 helper.log')
  }
  return message
}

export class NativeTransport {
  private readonly host: NativeMessagingHost
  private port: chrome.runtime.Port | null = null
  private portReady = false
  private portRetryTimer: ReturnType<typeof setTimeout> | null = null
  private portHeartbeatTimer: ReturnType<typeof setTimeout> | null = null
  private backgroundActive = false
  private watchers = 0
  private lastError: string | null = null
  private lastDshActive = false
  private statusCache: { at: number; status: BridgeStatus } | null = null
  private taskAvailableHandler: (() => void) | null = null
  private captureResultHandler: ((payload: Record<string, unknown>) => void) | null = null
  private catalogChangedHandler: ((at: string) => void) | null = null

  constructor(host: NativeMessagingHost = chromeNativeMessagingHost) {
    this.host = host
  }

  onTaskAvailable(handler: () => void): void {
    this.taskAvailableHandler = handler
  }

  onCaptureResult(handler: (payload: Record<string, unknown>) => void): void {
    this.captureResultHandler = handler
  }

  onCatalogChanged(handler: (at: string) => void): void {
    this.catalogChangedHandler = handler
  }

  request<T>(method: string, params?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        this.lastError = t('本地助手没有回应(超时)')
        reject(new Error(this.lastError))
      }, timeoutMs)
      try {
        this.host.sendNativeMessage(HOST_NAME, { method, ...(params ? { params } : {}) }, response => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          const error = this.host.lastError()
          if (error) {
            this.lastError = nativeErrorText(error)
            reject(new Error(this.lastError))
            return
          }
          if (!isRecord(response)) {
            this.lastError = t('本地助手没有回应')
            reject(new Error(this.lastError))
            return
          }
          if (typeof response.error === 'string' && response.error) {
            this.lastError = response.error
            reject(new Error(response.error))
            return
          }
          this.lastError = null
          if (response.dshActive === true || response.dshActive === false) {
            this.lastDshActive = response.dshActive as boolean
          }
          resolve(response as T)
        })
      } catch (error) {
        settled = true
        clearTimeout(timer)
        this.lastError = (error as Error).message || String(error)
        reject(error instanceof Error ? error : new Error(this.lastError))
      }
    })
  }

  getLastError(): string | null {
    return this.lastError
  }

  isConnected(): boolean {
    return this.port !== null && this.portReady
  }

  async getStatus(): Promise<BridgeStatus> {
    if (this.port) {
      return { paired: this.portReady, connected: this.portReady, dshActive: this.lastDshActive, lastError: this.lastError }
    }
    const cached = this.statusCache
    if (cached && Date.now() - cached.at < STATUS_CACHE_MS) return cached.status
    let status: BridgeStatus
    try {
      const response = await this.request<{ dshActive?: boolean }>('status')
      status = { paired: true, connected: false, dshActive: response.dshActive === true, lastError: null }
    } catch (error) {
      status = { paired: false, connected: false, dshActive: false, lastError: (error as Error).message }
    }
    this.statusCache = { at: Date.now(), status }
    return status
  }

  setBackgroundActive(active: boolean): void {
    this.backgroundActive = active
    this.updatePort()
  }

  setWatched(active: boolean): void {
    this.watchers = Math.max(0, this.watchers + (active ? 1 : -1))
    this.updatePort()
  }

  private updatePort(): void {
    if (this.backgroundActive || this.watchers > 0) this.connectPort()
    else this.disconnectPort()
  }

  private retryPort(): void {
    if (this.portRetryTimer || (!this.backgroundActive && this.watchers === 0)) return
    this.portRetryTimer = setTimeout(() => {
      this.portRetryTimer = null
      this.connectPort()
    }, PORT_RETRY_MS)
  }

  private armHeartbeat(): void {
    if (this.portHeartbeatTimer) clearTimeout(this.portHeartbeatTimer)
    this.portHeartbeatTimer = setTimeout(() => {
      this.lastError = t('本地助手没有回应(超时)')
      this.disconnectPort()
      if (this.backgroundActive || this.watchers > 0) this.connectPort()
    }, PORT_HEARTBEAT_MS)
  }

  private connectPort(): void {
    if (this.port || this.portRetryTimer) return
    try {
      const port = this.host.connectNative(HOST_NAME)
      this.port = port
      this.portReady = false
      this.statusCache = null
      port.onMessage.addListener(message => {
        if (this.port === port) this.handlePortMessage(message)
      })
      port.onDisconnect.addListener(() => {
        const error = this.host.lastError()
        if (this.port !== port) return
        this.port = null
        this.portReady = false
        this.lastDshActive = false
        this.statusCache = null
        if (this.portHeartbeatTimer) clearTimeout(this.portHeartbeatTimer)
        this.portHeartbeatTimer = null
        if (error) this.lastError = nativeErrorText(error)
        logger.debug('NM port disconnected')
        this.retryPort()
      })
      this.armHeartbeat()
      port.postMessage({ method: 'connect' })
      logger.debug('NM port opened')
    } catch (error) {
      this.disconnectPort()
      this.lastError = (error as Error).message || String(error)
      logger.warn('NM port connect failed:', error)
      this.retryPort()
    }
  }

  private disconnectPort(): void {
    if (this.portRetryTimer) clearTimeout(this.portRetryTimer)
    if (this.portHeartbeatTimer) clearTimeout(this.portHeartbeatTimer)
    this.portRetryTimer = null
    this.portHeartbeatTimer = null
    this.portReady = false
    this.lastDshActive = false
    this.statusCache = null
    const port = this.port
    this.port = null
    try { port?.disconnect() } catch {}
  }

  private handlePortMessage(message: unknown): void {
    if (!isRecord(message)) return
    if (message.ok === false && typeof message.error === 'string') {
      this.lastError = nativeErrorText(message.error)
      this.disconnectPort()
      this.retryPort()
      return
    }
    if (message.ok === true && message.connected === true) {
      this.portReady = true
      this.lastError = null
      this.armHeartbeat()
      if (typeof message.dshActive === 'boolean') this.lastDshActive = message.dshActive
      return
    }
    if (!this.portReady) return
    if (message.event === 'task-available') {
      this.taskAvailableHandler?.()
      return
    }
    if (message.event === 'capture-result') {
      const payload = isRecord(message.payload) ? message.payload : {}
      this.captureResultHandler?.(payload)
      return
    }
    if (message.event === 'catalog-changed') {
      this.catalogChangedHandler?.(typeof message.at === 'string' ? message.at : '')
      return
    }
    if (message.event === 'heartbeat') {
      if (typeof message.dshActive === 'boolean') this.lastDshActive = message.dshActive
      if (typeof message.challenge !== 'string' || !message.challenge) return
      try {
        this.port?.postMessage({ method: 'heartbeat', params: { challenge: message.challenge } })
        this.lastError = null
        this.armHeartbeat()
      } catch (error) {
        this.lastError = (error as Error).message || String(error)
        this.disconnectPort()
        this.retryPort()
      }
      return
    }
    logger.debug('NM port frame:', String(message.event ?? 'unknown'))
  }
}
