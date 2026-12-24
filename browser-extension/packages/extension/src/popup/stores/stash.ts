import { t } from '../../lib/i18n'
import { isStashBlockReason, type StashBlockReason } from '../../lib/stash-eligibility'
import type { StashTagsPayload, StashTagsResult } from '../../bridge/client'

export interface StashEntry {
  url: string
  title: string
  body: string
  siteName: string
  cover: string
  captureMethod: 'selection' | 'page'
  truncated: boolean
}

export interface StashCatalogItem {
  id: string
  tags: string[]
}

export interface StashCatalog {
  at: string
  tags: string[]
  urls: Record<string, string>
  items: Record<string, StashCatalogItem>
}

export interface StashSource {
  tabId: number
  windowId: number
  url: string
}

export interface StashSourceChange {
  tabId: number
  url: string
}

export interface StashSavePayload {
  operationId: string
  url: string
  title: string
  body: string
  cover: string
  siteName: string
  tags: string[]
  captureMethod?: 'selection' | 'page'
  truncated?: boolean
  replaceItemId?: string
}

export interface StashSaveResponse {
  ok: boolean
  queued?: boolean
  operationId?: string
  itemId?: string
  duplicate?: boolean
  replaced?: boolean
  dshActive?: boolean
  error?: string
  markdown?: string
}

const EMPTY_CATALOG: StashCatalog = { at: '', tags: [], urls: {}, items: {} }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function findCatalogItem(catalog: StashCatalog, url: string): StashCatalogItem | null {
  if (!url) return null
  return catalog.items[url] ?? null
}

export interface StashPendingCapture {
  itemId: string | null
  acceptedAt: string
}

export function isPendingCaptureStale(
  pending: StashPendingCapture | null,
  catalog: StashCatalog,
  url: string,
): boolean {
  if (!pending || !catalog.at) return false
  if (findCatalogItem(catalog, url)) return false
  if (pending.itemId) return true
  return pending.acceptedAt !== '' && catalog.at > pending.acceptedAt
}

export async function requestStashEntry(tabId?: number): Promise<{
  entry: StashEntry | null
  source: StashSource | null
  error?: string
  reason?: StashBlockReason
}> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({
      type: 'STASH_EXTRACT',
      ...(tabId ? { payload: { tabId } } : {}),
    })
    if (!isRecord(response)) return { entry: null, source: null, error: t('没有收到页面读取结果') }
    if (response.ok === false) {
      return {
        entry: null,
        source: null,
        error: typeof response.error === 'string' ? response.error : t('读取当前页失败'),
        ...(isStashBlockReason(response.reason) ? { reason: response.reason } : {}),
      }
    }

    const raw = response.entry
    if (!isRecord(raw)) return { entry: null, source: null, error: t('当前页没有可收录的内容') }

    const sourceValue = isRecord(response.source) ? response.source : null
    const source = sourceValue
      && Number.isInteger(sourceValue.tabId)
      && Number.isInteger(sourceValue.windowId)
      && typeof sourceValue.url === 'string'
      ? {
        tabId: sourceValue.tabId as number,
        windowId: sourceValue.windowId as number,
        url: sourceValue.url,
      }
      : null

    return {
      source,
      entry: {
        url: typeof raw.url === 'string' ? raw.url : '',
        title: typeof raw.title === 'string' ? raw.title : '',
        body: typeof raw.body === 'string' ? raw.body : '',
        siteName: typeof raw.siteName === 'string' ? raw.siteName : '',
        cover: typeof raw.cover === 'string' ? raw.cover : '',
        captureMethod: raw.captureMethod === 'selection' ? 'selection' : 'page',
        truncated: raw.truncated === true,
      },
    }
  } catch (error) {
    return { entry: null, source: null, error: (error as Error).message || t('读取当前页失败') }
  }
}

export async function requestStashCatalog(): Promise<StashCatalog> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'STASH_CATALOG' })
    if (isRecord(response) && response.ok === false) return EMPTY_CATALOG

    const raw = isRecord(response) && isRecord(response.catalog) ? response.catalog : response
    if (!isRecord(raw)) return EMPTY_CATALOG

    const tags = Array.isArray(raw.tags)
      ? Array.from(new Set(raw.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean)))
      : []

    const urls: Record<string, string> = {}
    if (isRecord(raw.urls)) {
      for (const [key, value] of Object.entries(raw.urls)) {
        if (typeof value === 'string' && value) urls[key] = value
      }
    }

    const items: Record<string, StashCatalogItem> = {}
    if (isRecord(raw.items)) {
      for (const [key, value] of Object.entries(raw.items)) {
        if (!isRecord(value) || typeof value.id !== 'string' || !value.id) continue
        items[key] = {
          id: value.id,
          tags: Array.isArray(value.tags)
            ? value.tags.filter((tag): tag is string => typeof tag === 'string')
            : [],
        }
      }
    }

    return {
      at: typeof raw.at === 'string' ? raw.at : '',
      tags,
      urls,
      items,
    }
  } catch {
    return EMPTY_CATALOG
  }
}

export async function requestStashSave(payload: StashSavePayload): Promise<StashSaveResponse> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'STASH_SAVE', payload })
    if (!isRecord(response)) return { ok: false, error: t('本地助手没有回应') }

    if (response.ok === true) {
      return {
        ok: true,
        queued: response.queued === true,
        operationId: typeof response.operationId === 'string' ? response.operationId : payload.operationId,
        itemId: typeof response.itemId === 'string' ? response.itemId : undefined,
        duplicate: response.duplicate === true,
        replaced: response.replaced === true,
        dshActive: response.dshActive === true,
      }
    }

    return {
      ok: false,
      error: typeof response.error === 'string' && response.error ? response.error : t('收录失败，请重试'),
      markdown: typeof response.markdown === 'string' ? response.markdown : undefined,
    }
  } catch (error) {
    return { ok: false, error: (error as Error).message || t('本地助手没有回应') }
  }
}

export type StashSubmitOutcome<T> =
  | { sent: true; result: T }
  | { sent: false; source: StashSourceChange }

export async function submitWhenSourceMatches<T>(
  tabId: number | undefined,
  heldUrl: string,
  submit: () => Promise<T>,
): Promise<StashSubmitOutcome<T>> {
  if (typeof tabId !== 'number') return { sent: true, result: await submit() }
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  if (typeof tab?.url !== 'string' || tab.url === heldUrl) return { sent: true, result: await submit() }
  return { sent: false, source: { tabId, url: tab.url } }
}

export async function requestStashTags(payload: StashTagsPayload): Promise<StashTagsResult & { error?: string }> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'STASH_TAGS', payload })
    if (!isRecord(response)) return { ok: false, queued: false, error: t('标签没能同步到工作台') }
    if (response.ok === true) return { ok: true, queued: response.queued === true }
    return {
      ok: false,
      queued: false,
      error: typeof response.error === 'string' && response.error ? response.error : t('标签没能同步到工作台'),
    }
  } catch (error) {
    return { ok: false, queued: false, error: (error as Error).message || t('标签没能同步到工作台') }
  }
}

export interface StashDownloadResponse {
  ok: boolean
  message?: string
  error?: string
}

export async function requestStashDownload(payload: { title: string; body: string }): Promise<StashDownloadResponse> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'STASH_DOWNLOAD', payload })
    if (!isRecord(response)) return { ok: false, error: t('下载失败，请重试') }
    if (response.ok === true) {
      return { ok: true, message: typeof response.message === 'string' ? response.message : undefined }
    }
    return { ok: false, error: typeof response.error === 'string' && response.error ? response.error : t('下载失败，请重试') }
  } catch (error) {
    return { ok: false, error: (error as Error).message || t('下载失败，请重试') }
  }
}

export async function requestBridgeConnected(): Promise<boolean | null> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'BRIDGE_STATUS' })
    if (!isRecord(response) || response.error) return null
    return response.connected === true
  } catch {
    return null
  }
}

export function createOperationId(): string {
  return `cap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function yamlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`
}

export function buildClipboardMarkdown(input: { title: string; url: string; body: string; tags: string[] }): string {
  const lines = ['---', `title: ${yamlString(input.title || '')}`, `source: ${yamlString(input.url || '')}`]
  if (input.tags.length > 0) {
    lines.push('tags:')
    for (const tag of input.tags) lines.push(`  - ${yamlString(tag)}`)
  } else {
    lines.push('tags: []')
  }
  lines.push('---', '', input.body || '')
  return lines.join('\n')
}
