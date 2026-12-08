import {
  initAdapters,
  checkAllPlatformsAuth,
  checkPlatformAuth,
  getAllPlatformMetas,
  getAdapter,
  getPlatformPreprocessConfigs,
} from '../adapters'
import * as wordpressAdapter from '../adapters/cms/wordpress'
import * as metaweblogAdapter from '../adapters/cms/metaweblog'
import { startBridgeClient, bridgeClient, getBridgeStatus, type CapturePayload } from '../bridge/client'
import { createLogger } from '../lib/logger'
import { initI18n, t } from '../lib/i18n'
import { migrateCmsAccountIds } from '../lib/cms-accounts'
import { buildTargetSnapshot, mergePlatformRows } from '../lib/targets'
import {
  clearSyncState,
  SYNC_STATE_KEY,
} from './sync-service'

const logger = createLogger('Background')

initI18n()

type CMSType = 'wordpress' | 'typecho' | 'metaweblog'

type MessageAction =
  | { type: 'GET_PLATFORMS' }
  | { type: 'CHECK_ALL_AUTH'; payload?: { forceRefresh?: boolean } }
  | { type: 'CHECK_AUTH'; payload: { platformId: string } }
  | { type: 'TEST_CMS_CONNECTION'; payload: { type: CMSType; url: string; username: string; password: string } }
  | { type: 'REFRESH_TARGETS' }
  | { type: 'BRIDGE_STATUS' }
  | { type: 'BRIDGE_WATCH_START' }
  | { type: 'BRIDGE_WATCH_STOP' }
  | { type: 'STASH_EXTRACT'; payload?: { tabId?: number } }
  | { type: 'STASH_CATALOG' }
  | { type: 'STASH_SAVE'; payload: CapturePayload }
  | { type: 'STASH_DOWNLOAD'; payload: { title: string; body: string } }
  | { type: 'GET_SYNC_STATE' }
  | { type: 'CLEAR_SYNC_STATE' }
  | { type: 'GET_PREPROCESS_CONFIGS'; platforms: string[] }

chrome.runtime.onMessage.addListener((message: MessageAction, sender, sendResponse) => {
  ;(async () => {
    try {
      sendResponse(await handleMessage(message, sender))
    } catch (error: any) {
      sendResponse({ error: error.message })
    }
  })()

  return true
})

async function handleMessage(message: MessageAction, sender?: chrome.runtime.MessageSender) {
  switch (message.type) {
    case 'GET_PLATFORMS': {
      await initAdapters()
      const platforms = getAllPlatformMetas()
      return { platforms }
    }

    case 'CHECK_ALL_AUTH': {
      await migrateCmsAccountIds().catch(() => {})
      const allPlatforms = await collectPlatforms(message.payload?.forceRefresh ?? false)
      await chrome.storage.local.set({ platformListCache: allPlatforms }).catch(() => {})
      void syncTargets().catch(error => logger.debug('Target snapshot unavailable:', error))
      return { platforms: allPlatforms }
    }

    case 'CHECK_AUTH': {
      const { platformId } = message.payload
      const auth = await checkPlatformAuth(platformId)
      return { auth }
    }

    case 'REFRESH_TARGETS': {
      await syncTargets()
      return { success: true }
    }

    case 'TEST_CMS_CONNECTION': {
      const { type, url, username, password } = message.payload
      const credentials = { url, username, password }

      try {
        let result
        switch (type) {
          case 'wordpress':
            result = await wordpressAdapter.testConnection(credentials)
            break
          case 'typecho':
            result = await metaweblogAdapter.testTypechoConnection(credentials)
            break
          case 'metaweblog':
            result = await metaweblogAdapter.testConnection(credentials)
            break
          default:
            return { success: false, error: t('不支持的 CMS 类型') }
        }
        return result
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }

    case 'BRIDGE_WATCH_START': {
      bridgeClient.setActivelyWatched(true)
      return { success: true }
    }

    case 'BRIDGE_WATCH_STOP': {
      bridgeClient.setActivelyWatched(false)
      return { success: true }
    }

    case 'BRIDGE_STATUS': {
      return await getBridgeStatus()
    }

    case 'STASH_EXTRACT': {
      return extractStashEntry(message.payload?.tabId)
    }

    case 'STASH_CATALOG': {
      try {
        return await bridgeClient.getCatalog()
      } catch (error) {
        logger.debug('Catalog unavailable, using empty table:', error)
        return { at: new Date().toISOString(), tags: [], urls: {} }
      }
    }

    case 'STASH_SAVE': {
      const payload = message.payload
      const markdown = buildCaptureMarkdown(payload)
      try {
        const result = await bridgeClient.saveCapture(payload)
        if (!result.ok) {
          return { ok: false, error: result.error || t('工作台未能收录该网页'), markdown }
        }
        return {
          ok: true,
          operationId: result.operationId,
          itemId: result.itemId,
          duplicate: result.duplicate ?? false,
          replaced: result.replaced ?? false,
        }
      } catch (error) {
        return { ok: false, error: errorMessage(error, t('收录失败')), markdown }
      }
    }

    case 'STASH_DOWNLOAD': {
      const title = typeof message.payload?.title === 'string' ? message.payload.title.trim() : ''
      const body = typeof message.payload?.body === 'string' ? message.payload.body : ''
      if (!title) return { ok: false, error: t('标题不能为空') }
      const adapter = await getAdapter('zip-download')
      if (!adapter) return { ok: false, error: t('下载功能不可用') }
      const result = await adapter.publish({ title, markdown: body })
      return result.success
        ? { ok: true, message: result.message }
        : { ok: false, error: result.error || t('下载失败，请重试') }
    }

    case 'GET_SYNC_STATE': {
      const storage = await chrome.storage.local.get(SYNC_STATE_KEY)
      return { syncState: storage[SYNC_STATE_KEY] || null }
    }

    case 'CLEAR_SYNC_STATE': {
      await clearSyncState()
      return { success: true }
    }

    case 'GET_PREPROCESS_CONFIGS': {
      await initAdapters()
      const configs = getPlatformPreprocessConfigs(message.platforms)
      const { deepCleanEnabled = false } = await chrome.storage.local.get('deepCleanEnabled')
      for (const key of Object.keys(configs)) {
        configs[key] = { ...configs[key], normalizeViaMarkdown: deepCleanEnabled }
      }
      return { configs }
    }

    default:
      return { error: 'Unknown message type' }
  }
}

function getCmsIcon(type: string): string {
  switch (type) {
    case 'wordpress':
      return 'https://s.w.org/style/images/about/WordPress-logotype-simplified.png'
    case 'typecho':
      return chrome.runtime.getURL('assets/typecho.ico')
    case 'metaweblog':
      return 'https://www.cnblogs.com/favicon.ico'
    default:
      return chrome.runtime.getURL('assets/icon-48.png')
  }
}

const STASH_BODY_LIMIT = 20000

interface StashEntry {
  url: string
  title: string
  body: string
  siteName: string
  cover?: string
  captureMethod: 'selection' | 'page'
  truncated: boolean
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

async function extractStashEntry(tabId?: number): Promise<
  | { ok: true; entry: StashEntry; source: { tabId: number; windowId: number; url: string } }
  | { ok: false; error: string }
> {
  try {
    const explicitTab = Number.isInteger(tabId) ? await chrome.tabs.get(tabId!).catch(() => null) : null
    const [activeTab] = explicitTab ? [explicitTab] : await chrome.tabs.query({ active: true, currentWindow: true })
    const tab = activeTab
    if (typeof tab?.id !== 'number' || typeof tab.windowId !== 'number') {
      return { ok: false, error: t('没有活动标签页') }
    }

    const pageUrl = tab.url || ''
    if (!/^https?:\/\//.test(pageUrl)) {
      return { ok: false, error: t('当前页不支持提取') }
    }

    let selection: any = null
    try {
      const response: any = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_SELECTION' })
      selection = response?.selection ?? response?.article ?? response ?? null
    } catch {
    }

    const selectionBody = typeof selection === 'string'
      ? selection
      : firstString(selection?.markdown, selection?.text, selection?.body, selection?.content)
    if (selectionBody.trim()) {
      return {
        ok: true,
        source: { tabId: tab.id, windowId: tab.windowId, url: pageUrl },
        entry: buildStashEntry({
          url: firstString(selection?.url, pageUrl),
          title: firstString(selection?.title, tab.title),
          body: stripLeadingHeading(selectionBody, firstString(selection?.title, tab.title) || ''),
          siteName: firstString(selection?.siteName, siteNameFromUrl(pageUrl)),
          cover: firstString(selection?.cover) || undefined,
          captureMethod: 'selection',
        }),
      }
    }

    let article: any = null
    try {
      const response: any = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_ARTICLE' })
      article = response?.article ?? null
    } catch (error) {
      return { ok: false, error: errorMessage(error, t('无法连接当前页提取脚本')) }
    }

    if (!article) return { ok: false, error: t('未能提取当前页正文') }

    const body = firstString(article.markdown, article.content, article.text, article.html)
    if (!body.trim()) return { ok: false, error: t('当前页没有可收录的正文') }

    return {
      ok: true,
      source: { tabId: tab.id, windowId: tab.windowId, url: pageUrl },
      entry: buildStashEntry({
        url: firstString(article.source?.url, pageUrl),
        title: firstString(article.title, tab.title),
        body: stripLeadingHeading(body, firstString(article.title, tab.title) || ''),
        siteName: firstString(article.siteName, siteNameFromUrl(pageUrl)),
        cover: firstString(article.cover) || undefined,
        captureMethod: 'page',
      }),
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error, t('提取失败')) }
  }
}

chrome.runtime.onInstalled.addListener(async details => {
  logger.info(' Installed:', details.reason, details.previousVersion)

  await initAdapters()
})

const LEGACY_STORAGE_KEYS = [
  'mcpEnabled', 'mcpToken', 'mcpServerUrl',
  'bridgeEnabled', 'bridgeToken', 'bridgeServerUrl',
  'floatingButtonEnabled', 'syncHistory', 'pendingArticle', 'selectedPlatforms',
] as const

async function migrateLegacyBridgeSettings(): Promise<void> {
  await chrome.storage.local.remove([...LEGACY_STORAGE_KEYS]).catch(() => {})
}

bridgeClient.setBackgroundActive(true)

migrateLegacyBridgeSettings()
  .then(() => migrateCmsAccountIds())
  .catch(() => {})
  .finally(() => {
    startBridgeClient()
  })

async function syncTargets(): Promise<void> {
  const storage = await chrome.storage.local.get(['platformListCache', 'cmsAccounts', 'hiddenPlatforms'])
  await initAdapters()
  const snapshot = buildTargetSnapshot({
    platforms: mergePlatformRows(getAllPlatformMetas(), storage.platformListCache),
    cmsAccounts: storage.cmsAccounts,
    hidden: storage.hiddenPlatforms,
  })
  await bridgeClient.saveTargets(snapshot)
}

const BRIDGE_POLL_ALARM = 'bridge-poll'
chrome.alarms.create(BRIDGE_POLL_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== BRIDGE_POLL_ALARM) return
  void bridgeClient.processPendingTasks()
})

async function preCheckPlatformsAuth() {
  logger.info(' Pre-checking platform auth...')
  try {
    await migrateCmsAccountIds().catch(() => {})
    const allPlatforms = await collectPlatforms(false)
    await chrome.storage.local.set({ platformListCache: allPlatforms }).catch(() => {})
    void syncTargets().catch(error => logger.debug('Target snapshot unavailable:', error))
    logger.info(' Pre-check completed')
  } catch (error) {
    logger.error(' Pre-check failed:', error)
  }
}

async function collectPlatforms(forceRefresh: boolean) {
  const dslPlatforms = await checkAllPlatformsAuth(forceRefresh)
  const dslWithType = dslPlatforms.map((p: any) => ({
    ...p,
    sourceType: 'dsl' as const,
  }))

  const cmsStorage = await chrome.storage.local.get('cmsAccounts')
  const cmsAccounts = cmsStorage.cmsAccounts || []
  const cmsPlatforms = cmsAccounts
    .filter((a: any) => a?.connectionStatus === 'verified')
    .map((a: any) => ({
      id: a.id,
      name: a.name,
      icon: getCmsIcon(a.type),
      homepage: a.url,
      isAuthenticated: true,
      username: a.username,
      sourceType: 'cms' as const,
      cmsType: a.type,
    }))

  return [...dslWithType, ...cmsPlatforms]
}

chrome.runtime.onStartup.addListener(() => {
  logger.info(' Browser started, pre-checking auth...')
  preCheckPlatformsAuth()
})

preCheckPlatformsAuth()

async function clearOrphanedRules() {
  try {
    const rules = await chrome.declarativeNetRequest.getDynamicRules()
    if (rules.length > 0) {
      logger.info(`Clearing ${rules.length} orphaned dynamic rules...`)
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: rules.map(r => r.id),
      })
      logger.info('Orphaned rules cleared')
    }
  } catch (error) {
    logger.error('Failed to clear orphaned rules:', error)
  }
}

clearOrphanedRules()

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(error => {
  logger.error('Failed to enable side panel on action click:', error)
})

logger.info('Service Worker started')
