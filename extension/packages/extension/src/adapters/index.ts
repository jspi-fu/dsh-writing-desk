import {
  adapterRegistry,
  type PlatformAdapter,
  type PlatformMeta,
  type Article,
  type SyncResult,
} from '@wechatsync/core'
import { createExtensionRuntime } from '../runtime/extension'
import { createLogger } from '../lib/logger'

import {
  DoubanAdapter,
  XueqiuAdapter,
  SohuAdapter,
  WoshipmAdapter,
  ZhihuAdapter,
  JuejinAdapter,
  CSDNAdapter,
  WeiboAdapter,
  BilibiliAdapter,
  BaijiahaoAdapter,
  YuqueAdapter,
  WeixinAdapter,
  Cto51Adapter,
  ImoocAdapter,
  OschinaAdapter,
  SegmentfaultAdapter,
  CnblogsAdapter,
  ZipDownloadAdapter,
  EastmoneyAdapter,
  AliyunAdapter,
} from '@wechatsync/core'

const privateModules = import.meta.glob<Record<string, unknown>>(
  '@wechatsync/core/adapters/platforms/private/*.ts',
  { eager: true }
)

type AdapterConstructor = new (...args: unknown[]) => PlatformAdapter

function getPrivateAdapters(): AdapterConstructor[] {
  const adapters: AdapterConstructor[] = []
  for (const mod of Object.values(privateModules)) {
    for (const [name, exported] of Object.entries(mod as Record<string, unknown>)) {
      if (typeof exported === 'function' && name.endsWith('Adapter')) {
        try {
          const instance = new (exported as AdapterConstructor)()
          if (instance && (instance as unknown as { meta?: unknown }).meta) {
            adapters.push(exported as AdapterConstructor)
          }
        } catch {
        }
      }
    }
  }
  return adapters
}

const ADAPTER_CLASSES: AdapterConstructor[] = [
  ZhihuAdapter,
  JuejinAdapter,
  WeiboAdapter,
  BilibiliAdapter,
  BaijiahaoAdapter,
  CSDNAdapter,
  YuqueAdapter,
  DoubanAdapter,
  SohuAdapter,
  XueqiuAdapter,
  WeixinAdapter,
  WoshipmAdapter,
  Cto51Adapter,
  ImoocAdapter,
  OschinaAdapter,
  SegmentfaultAdapter,
  CnblogsAdapter,
  ZipDownloadAdapter,
  EastmoneyAdapter,
  AliyunAdapter,
  ...getPrivateAdapters(),
]

interface AdapterEntry {
  meta: PlatformMeta
  factory: () => PlatformAdapter
  preprocessConfig?: Record<string, unknown>
}

const adapterEntries: AdapterEntry[] = ADAPTER_CLASSES.map(AdapterClass => {
  const instance = new AdapterClass()
  return {
    meta: instance.meta,
    factory: () => new AdapterClass(),
    preprocessConfig: (instance as unknown as { preprocessConfig?: Record<string, unknown> }).preprocessConfig,
  }
})

const logger = createLogger('WechatSync')

const runtime = createExtensionRuntime()

let initialized = false

export async function initAdapters(): Promise<void> {
  if (initialized) return

  adapterRegistry.setRuntime(runtime)

  for (const entry of adapterEntries) {
    try {
      adapterRegistry.register(entry)
    } catch (error) {
      logger.error('Failed to register adapter:', error)
    }
  }

  initialized = true
}

export async function getAdapter(platformId: string): Promise<PlatformAdapter | null> {
  await initAdapters()
  return adapterRegistry.get(platformId)
}

export function getAllPlatformMetas() {
  return adapterRegistry.getAllMeta()
}

export function getPlatformPreprocessConfig(platformId: string) {
  return adapterRegistry.getPreprocessConfig(platformId)
}

export function getPlatformPreprocessConfigs(platformIds: string[]) {
  return adapterRegistry.getPreprocessConfigs(platformIds)
}

const AUTH_CACHE_KEY = 'authCache'
const AUTH_CACHE_TTL_AUTHENTICATED = 5 * 60 * 1000
const AUTH_CACHE_TTL_UNAUTHENTICATED = 30 * 1000
const AUTH_CHECK_CONCURRENCY = 5
const AUTH_CHECK_TIMEOUT = 10 * 1000
const PUBLISH_TIMEOUT = 10 * 60 * 1000

async function withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(errorMessage)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function checkPlatformAuth(platformId: string) {
  const adapter = await getAdapter(platformId)
  if (!adapter) {
    return { isAuthenticated: false, error: 'Platform not found' }
  }
  try {
    return await withTimeout(
      adapter.checkAuth(),
      AUTH_CHECK_TIMEOUT,
      `认证检查超时（${AUTH_CHECK_TIMEOUT / 1000}秒）`
    )
  } catch (error) {
    return { isAuthenticated: false, error: (error as Error).message }
  }
}

interface AuthCacheItem {
  isAuthenticated: boolean
  username?: string
  error?: string
  timestamp: number
}

interface AuthCache {
  [platformId: string]: AuthCacheItem
}

async function getCachedAuth(): Promise<AuthCache> {
  try {
    const storage = await chrome.storage.local.get(AUTH_CACHE_KEY)
    return storage[AUTH_CACHE_KEY] || {}
  } catch {
    return {}
  }
}

async function setCachedAuth(cache: AuthCache): Promise<void> {
  await chrome.storage.local.set({ [AUTH_CACHE_KEY]: cache })
}

export async function clearAuthCache(): Promise<void> {
  await chrome.storage.local.remove(AUTH_CACHE_KEY)
}

export async function checkAllPlatformsAuth(forceRefresh = false) {
  await initAdapters()

  const metas = adapterRegistry.getAllMeta()
  const cache = await getCachedAuth()
  const now = Date.now()
  const results: Array<PlatformMeta & { isAuthenticated: boolean; username?: string; error?: string }> = []
  const needsCheck: PlatformMeta[] = []

  logger.debug(' Checking auth for platforms:', metas.map(m => m.id), forceRefresh ? '(force refresh)' : '')

  for (const meta of metas) {
    const cached = cache[meta.id]
    const cacheTTL = cached?.isAuthenticated ? AUTH_CACHE_TTL_AUTHENTICATED : AUTH_CACHE_TTL_UNAUTHENTICATED
    const cacheValid = cached && (now - cached.timestamp < cacheTTL) && !forceRefresh

    if (cacheValid) {
      logger.debug(` Using cached auth for ${meta.id} (TTL: ${cacheTTL / 1000}s)`)
      results.push({
        ...meta,
        isAuthenticated: cached.isAuthenticated,
        username: cached.username,
        error: cached.error,
      })
    } else {
      needsCheck.push(meta)
    }
  }

  if (needsCheck.length > 0) {
    logger.debug(` Need to check ${needsCheck.length} platforms in parallel`)

    for (let i = 0; i < needsCheck.length; i += AUTH_CHECK_CONCURRENCY) {
      const batch = needsCheck.slice(i, i + AUTH_CHECK_CONCURRENCY)
      const batchResults = await Promise.all(batch.map(async (meta) => {
        try {
          const adapter = await adapterRegistry.get(meta.id)
          if (adapter) {
            logger.debug(` Checking auth for ${meta.id}...`)
            const auth = await withTimeout(
              adapter.checkAuth(),
              AUTH_CHECK_TIMEOUT,
              `认证检查超时（${AUTH_CHECK_TIMEOUT / 1000}秒）`
            )
            logger.debug(` ${meta.id} auth result:`, auth)

            cache[meta.id] = {
              isAuthenticated: auth.isAuthenticated,
              username: auth.username,
              error: auth.error,
              timestamp: now,
            }

            return {
              ...meta,
              isAuthenticated: auth.isAuthenticated,
              username: auth.username,
              error: auth.error,
            }
          }
          return { ...meta, isAuthenticated: false, error: 'Adapter not found' }
        } catch (error) {
          logger.error(`${meta.id} auth error:`, error)

          cache[meta.id] = {
            isAuthenticated: false,
            error: (error as Error).message,
            timestamp: now,
          }

          return {
            ...meta,
            isAuthenticated: false,
            error: (error as Error).message,
          }
        }
      }))
      results.push(...batchResults)
    }
  }

  await setCachedAuth(cache)

  return results
}

export type ImageProgressCallback = (platform: string, current: number, total: number) => void

export type SyncStage = 'starting' | 'uploading_images' | 'saving' | 'completed' | 'failed'

export interface SyncDetailProgress {
  platform: string
  platformName: string
  stage: SyncStage
  imageProgress?: { current: number; total: number }
  result?: SyncResult
  error?: string
}

export interface SyncCallbacks {
  onResult?: (result: SyncResult) => void
  onImageProgress?: ImageProgressCallback
  onDetailProgress?: (progress: SyncDetailProgress) => void
}

export async function syncToPlatform(
  platformId: string,
  article: Article,
  options?: { draftOnly?: boolean },
  onImageProgress?: ImageProgressCallback
): Promise<SyncResult> {
  const adapter = await getAdapter(platformId)
  if (!adapter) {
    return {
      platform: platformId,
      success: false,
      error: 'Platform not found',
      timestamp: Date.now(),
    }
  }

  try {
    let platformArticle = article
    const platformContents = (article as any).platformContents as Record<string, { html: string; markdown: string }> | undefined
    if (platformContents?.[platformId]) {
      const content = platformContents[platformId]
      platformArticle = {
        ...article,
        html: content.html,
        markdown: content.markdown,
      }
    }

    return await withTimeout(
      adapter.publish(platformArticle, {
        draftOnly: options?.draftOnly ?? true,
        onImageProgress: onImageProgress
          ? (current: number, total: number) => onImageProgress(platformId, current, total)
          : undefined,
      }),
      PUBLISH_TIMEOUT,
      `发布超时（${PUBLISH_TIMEOUT / 60000}分钟）`
    )
  } catch (error) {
    return {
      platform: platformId,
      success: false,
      error: (error as Error).message,
      timestamp: Date.now(),
    }
  }
}

const CONCURRENCY_LIMIT = 3

let syncAbortController: AbortController | null = null

export function cancelSync(): boolean {
  if (syncAbortController) {
    syncAbortController.abort()
    syncAbortController = null
    return true
  }
  return false
}

export function isSyncing(): boolean {
  return syncAbortController !== null
}

export async function syncToMultiplePlatforms(
  platformIds: string[],
  article: Article,
  callbacks?: SyncCallbacks,
): Promise<SyncResult[]> {
  syncAbortController = new AbortController()
  const signal = syncAbortController.signal

  const results: SyncResult[] = []

  const getPlatformName = (platformId: string): string => {
    const meta = getAllPlatformMetas().find(p => p.id === platformId)
    return meta?.name || platformId
  }

  const syncOne = async (platformId: string): Promise<SyncResult> => {
    const platformName = getPlatformName(platformId)

    if (signal.aborted) {
      const cancelledResult: SyncResult = {
        platform: platformId,
        success: false,
        error: '已取消',
        timestamp: Date.now(),
      }
      callbacks?.onDetailProgress?.({
        platform: platformId,
        platformName,
        stage: 'failed',
        result: cancelledResult,
        error: '已取消',
      })
      return cancelledResult
    }

    callbacks?.onDetailProgress?.({
      platform: platformId,
      platformName,
      stage: 'starting',
    })

    const wrappedImageProgress: ImageProgressCallback | undefined = callbacks?.onImageProgress || callbacks?.onDetailProgress
      ? (platform, current, total) => {
          callbacks?.onImageProgress?.(platform, current, total)
          callbacks?.onDetailProgress?.({
            platform: platformId,
            platformName,
            stage: 'uploading_images',
            imageProgress: { current, total },
          })
          if (current === total && total > 0) {
            callbacks?.onDetailProgress?.({
              platform: platformId,
              platformName,
              stage: 'saving',
            })
          }
        }
      : undefined

    const result = await syncToPlatform(
      platformId,
      article,
      undefined,
      wrappedImageProgress
    )

    callbacks?.onDetailProgress?.({
      platform: platformId,
      platformName,
      stage: result.success ? 'completed' : 'failed',
      result,
      error: result.error,
    })

    callbacks?.onResult?.(result)

    return result
  }

  for (let i = 0; i < platformIds.length; i += CONCURRENCY_LIMIT) {
    if (signal.aborted) {
      const remaining = platformIds.slice(i)
      for (const platformId of remaining) {
        const cancelledResult: SyncResult = {
          platform: platformId,
          success: false,
          error: '已取消',
          timestamp: Date.now(),
        }
        results.push(cancelledResult)
        callbacks?.onResult?.(cancelledResult)
      }
      break
    }

    const batch = platformIds.slice(i, i + CONCURRENCY_LIMIT)
    const batchResults = await Promise.all(batch.map(syncOne))
    results.push(...batchResults)
  }

  syncAbortController = null

  return results
}
