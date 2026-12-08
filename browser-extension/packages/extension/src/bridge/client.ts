import { generateSyncId, performSync } from '../background/sync-service'
import {
  chromeNativeMessagingHost,
  NativeTransport,
  type BridgeStatus,
  type NativeMessagingHost,
} from './transport'
import { DeliveryPipeline } from './delivery'
import { TaskPresenter } from './task-presentation'
import type { DispatchTargetSnapshot } from '../lib/targets'

export interface DeskCatalog {
  at: string
  tags: string[]
  urls: Record<string, string>
}

export interface CapturePayload {
  operationId?: string
  url: string
  title: string
  body: string
  siteName?: string
  tags?: string[]
  cover?: string
  captureMethod?: string
  truncated?: boolean
  replaceItemId?: string
}

export interface CaptureResult {
  operationId: string
  ok: boolean
  queued?: boolean
  itemId?: string
  error?: string
  duplicate?: boolean
  replaced?: boolean
  dshActive?: boolean
}

export type { BridgeStatus }

export interface BridgeClientDeps {
  host?: NativeMessagingHost
  performSync?: typeof performSync
  generateSyncId?: () => string
}

export class BridgeClient {
  private readonly transport: NativeTransport
  private readonly delivery: DeliveryPipeline

  constructor(deps: BridgeClientDeps = {}) {
    this.transport = new NativeTransport(deps.host ?? chromeNativeMessagingHost)
    this.delivery = new DeliveryPipeline({
      transport: this.transport,
      performSync: deps.performSync ?? performSync,
      generateSyncId: deps.generateSyncId ?? generateSyncId,
      presentation: new TaskPresenter(),
    })
    this.transport.onTaskAvailable(() => {
      void this.delivery.processPendingTasks()
    })
    this.transport.onCaptureResult(payload => {
      chrome.runtime.sendMessage({ type: 'BRIDGE_CAPTURE_RESULT', payload }).catch(() => {})
    })
  }

  getLastError(): string | null {
    return this.transport.getLastError()
  }

  isConnected(): boolean {
    return this.transport.isConnected()
  }

  getStatus(): Promise<BridgeStatus> {
    return this.transport.getStatus()
  }

  setBackgroundActive(active: boolean): void {
    this.transport.setBackgroundActive(active)
  }

  setActivelyWatched(active: boolean): void {
    this.transport.setWatched(active)
  }

  processPendingTasks(): Promise<void> {
    return this.delivery.processPendingTasks()
  }

  normalizeCatalog(payload: Record<string, unknown>): DeskCatalog {
    const tags = Array.isArray(payload.tags)
      ? payload.tags.filter((tag): tag is string => typeof tag === 'string')
      : []
    const rawUrls = payload.urls
    const urls: Record<string, string> = {}
    if (rawUrls !== null && typeof rawUrls === 'object' && !Array.isArray(rawUrls)) {
      for (const [url, itemId] of Object.entries(rawUrls)) {
        if (typeof itemId === 'string') urls[url] = itemId
      }
    }
    return {
      at: typeof payload.at === 'string' ? payload.at : new Date().toISOString(),
      tags,
      urls,
    }
  }

  async getCatalog(): Promise<DeskCatalog> {
    const response = await this.transport.request<Record<string, unknown>>('catalog')
    return this.normalizeCatalog(response)
  }

  async saveTargets(snapshot: DispatchTargetSnapshot): Promise<void> {
    await this.transport.request('targets', snapshot as unknown as Record<string, unknown>)
  }

  async saveCapture(payload: CapturePayload): Promise<CaptureResult> {
    const operationId = typeof payload.operationId === 'string' && payload.operationId.trim()
      ? payload.operationId.trim()
      : generateId('capture')
    const response = await this.transport.request<Record<string, unknown>>('capture', { ...(payload as unknown as Record<string, unknown>), operationId })
    return {
      operationId: typeof response.operationId === 'string' ? response.operationId : operationId,
      ok: true,
      queued: true,
      dshActive: response.dshActive === true,
    }
  }
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export const bridgeClient = new BridgeClient()

export function startBridgeClient(): void {
  bridgeClient.setBackgroundActive(true)
  void bridgeClient.processPendingTasks()
}

export async function getBridgeStatus(): Promise<BridgeStatus> {
  return bridgeClient.getStatus()
}
