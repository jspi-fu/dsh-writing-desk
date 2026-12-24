import type {
  CapturePayload,
  CaptureResult,
  DeskCatalog,
  StashTagsPayload,
  StashTagsResult,
} from '../bridge/client'
import { t } from '../lib/i18n'
import { blockReasonForUrl, reasonCopy, type StashBlockReason } from '../lib/stash-eligibility'

const STASH_BODY_LIMIT = 200_000

export interface StashEntry {
  url: string
  title: string
  body: string
  siteName: string
  cover?: string
  captureMethod: 'selection' | 'page'
  truncated: boolean
}

export interface StashSource {
  tabId: number
  windowId: number
  url: string
}

export interface StashExtractFailure {
  ok: false
  error: string
  reason?: StashBlockReason
}

export type StashExtractResult =
  | { ok: true; entry: StashEntry; source: StashSource }
  | StashExtractFailure

export interface StashTab {
  id?: number
  windowId?: number
  url?: string
  title?: string
}

export interface StashTabs {
  get(tabId: number): Promise<StashTab | null>
  queryActive(): Promise<StashTab[]>
  send(tabId: number, message: Record<string, unknown>): Promise<unknown>
}

export interface StashBridge {
  getCatalog(): Promise<DeskCatalog>
  saveCapture(payload: CapturePayload): Promise<CaptureResult>
  saveTags(payload: StashTagsPayload): Promise<StashTagsResult>
}

export interface StashDeps {
  tabs: StashTabs
  bridge: StashBridge
}

export type StashRequest =
  | { type: 'STASH_EXTRACT'; payload?: { tabId?: number } }
  | { type: 'STASH_CATALOG' }
  | { type: 'STASH_SAVE'; payload: CapturePayload }
  | { type: 'STASH_TAGS'; payload: StashTagsPayload }

export interface StashSaveResponse {
  ok: boolean
  error?: string
  markdown?: string
  operationId?: string
  itemId?: string
  duplicate?: boolean
  replaced?: boolean
  queued?: boolean
  dshActive?: boolean
}

export type StashResponse = StashExtractResult | DeskCatalog | StashSaveResponse | StashTagsResult

export async function handleStashMessage(message: StashRequest, deps: StashDeps): Promise<StashResponse> {
  switch (message.type) {
    case 'STASH_EXTRACT':
      return extractStashEntry(message.payload?.tabId, deps.tabs)
    case 'STASH_CATALOG':
      return loadCatalog(deps.bridge)
    case 'STASH_SAVE':
      return saveCapture(message.payload, deps.bridge)
    case 'STASH_TAGS':
      return queueTags(message.payload, deps.bridge)
  }
}

async function loadCatalog(bridge: StashBridge): Promise<DeskCatalog> {
  try {
    return await bridge.getCatalog()
  } catch {
    return { at: new Date().toISOString(), tags: [], urls: {}, items: {} }
  }
}

async function saveCapture(payload: CapturePayload, bridge: StashBridge): Promise<StashSaveResponse> {
  const markdown = buildCaptureMarkdown(payload)
  try {
    const result = await bridge.saveCapture(payload)
    if (!result.ok) {
      return { ok: false, error: result.error || t('工作台未能收录该网页'), markdown }
    }
    return {
      ok: true,
      operationId: result.operationId,
      itemId: result.itemId,
      duplicate: result.duplicate ?? false,
      replaced: result.replaced ?? false,
      queued: result.queued === true,
      dshActive: result.dshActive === true,
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error, t('收录失败')), markdown }
  }
}

async function queueTags(payload: StashTagsPayload, bridge: StashBridge): Promise<StashTagsResult> {
  const result = await bridge.saveTags(payload)
  return { ok: result.ok, queued: result.queued }
}

function blocked(reason: StashBlockReason, error: string = reasonCopy(reason).title): StashExtractFailure {
  return { ok: false, reason, error }
}

async function extractStashEntry(tabId: number | undefined, tabs: StashTabs): Promise<StashExtractResult> {
  try {
    const explicitTab = Number.isInteger(tabId) ? await tabs.get(tabId as number) : null
    const activeTab = explicitTab ?? (await tabs.queryActive())[0]
    if (typeof activeTab?.id !== 'number' || typeof activeTab.windowId !== 'number') {
      return blocked('empty', t('没有活动标签页'))
    }

    const id = activeTab.id
    const windowId = activeTab.windowId
    const pageUrl = activeTab.url || ''
    const blockedReason = blockReasonForUrl(pageUrl)
    if (blockedReason) return blocked(blockedReason)

    let selection: any = null
    try {
      const response: any = await tabs.send(id, { type: 'EXTRACT_SELECTION' })
      selection = response?.selection ?? response?.article ?? response ?? null
    } catch {
    }

    const selectionBody = typeof selection === 'string'
      ? selection
      : firstString(selection?.markdown, selection?.text, selection?.body, selection?.content)
    if (selectionBody.trim()) {
      return {
        ok: true,
        source: { tabId: id, windowId, url: pageUrl },
        entry: buildStashEntry({
          url: firstString(selection?.url, pageUrl),
          title: firstString(selection?.title, activeTab.title),
          body: stripLeadingHeading(selectionBody, firstString(selection?.title, activeTab.title) || ''),
          siteName: firstString(selection?.siteName, siteNameFromUrl(pageUrl)),
          cover: firstString(selection?.cover) || undefined,
          captureMethod: 'selection',
        }),
      }
    }

    let article: any = null
    try {
      const response: any = await tabs.send(id, { type: 'EXTRACT_ARTICLE' })
      article = response?.article ?? null
    } catch {
      return blocked('no-permission', t('无法连接当前页提取脚本'))
    }

    if (!article) return blocked('empty', t('未能提取当前页正文'))

    const body = firstString(article.markdown, article.content, article.text, article.html)
    if (!body.trim()) return blocked('empty', t('当前页没有可收录的正文'))

    return {
      ok: true,
      source: { tabId: id, windowId, url: pageUrl },
      entry: buildStashEntry({
        url: firstString(article.source?.url, pageUrl),
        title: firstString(article.title, activeTab.title),
        body: stripLeadingHeading(body, firstString(article.title, activeTab.title) || ''),
        siteName: firstString(article.siteName, siteNameFromUrl(pageUrl)),
        cover: firstString(article.cover) || undefined,
        captureMethod: 'page',
      }),
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error, t('提取失败')) }
  }
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return fallback
}

function siteNameFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function buildStashEntry(input: Omit<StashEntry, 'truncated'>): StashEntry {
  const truncated = input.body.length > STASH_BODY_LIMIT
  return {
    ...input,
    body: truncated ? input.body.slice(0, STASH_BODY_LIMIT) : input.body,
    truncated,
  }
}

function stripLeadingHeading(body: string, title: string): string {
  if (!title) return body
  const normalized = body.replace(/\r\n/g, '\n').trimStart()
  const heading = `# ${title.trim()}`
  if (!normalized.startsWith(heading)) return body
  const rest = normalized.slice(heading.length)
  return rest.startsWith('\n') ? rest.slice(1) : rest
}

function buildCaptureMarkdown(payload: CapturePayload): string {
  const title = typeof payload?.title === 'string' ? payload.title : ''
  const url = typeof payload?.url === 'string' ? payload.url : ''
  const body = typeof payload?.body === 'string' ? payload.body : ''
  return `# ${title}\n\n> ${url}\n\n${body}`
}