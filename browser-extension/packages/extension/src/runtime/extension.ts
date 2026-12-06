import type { RuntimeInterface, RuntimeConfig } from '@wechatsync/core'
import type { Cookie, HeaderRule } from '@wechatsync/core'

const DEFAULT_FETCH_TIMEOUT = 30 * 1000

export class ExtensionRuntime implements RuntimeInterface {
  readonly type = 'extension' as const
  private ruleIdBase = Date.now() % 100000
  private ruleIdCounter = 0

  constructor(private config?: RuntimeConfig) {}

  async fetch(url: string, options?: RequestInit): Promise<Response> {
    const timeout = this.config?.timeout ?? DEFAULT_FETCH_TIMEOUT
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)

    try {
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        signal: controller.signal,
      })
      return response
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error(`请求超时（${timeout / 1000}秒）: ${url}`)
      }
      throw error
    } finally {
      clearTimeout(timeoutId)
    }
  }

  cookies = {
    async get(domain: string): Promise<Cookie[]> {
      const cookies = await chrome.cookies.getAll({ domain })
      return cookies.map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        secure: c.secure,
        httpOnly: c.httpOnly,
        expirationDate: c.expirationDate,
      }))
    },

    async set(cookie: Cookie): Promise<void> {
      await chrome.cookies.set({
        url: `https://${cookie.domain}${cookie.path || '/'}`,
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        expirationDate: cookie.expirationDate,
      })
    },

    async remove(name: string, domain: string): Promise<void> {
      await chrome.cookies.remove({
        url: `https://${domain}`,
        name,
      })
    },
  }

  async getCookie(domain: string, name: string): Promise<string | null> {
    const cookies = await chrome.cookies.getAll({ domain, name })
    return cookies.length > 0 ? cookies[0].value : null
  }

  storage = {
    async get<T>(key: string): Promise<T | null> {
      const result = await chrome.storage.local.get(key)
      return (result[key] as T) ?? null
    },

    async set<T>(key: string, value: T): Promise<void> {
      await chrome.storage.local.set({ [key]: value })
    },

    async remove(key: string): Promise<void> {
      await chrome.storage.local.remove(key)
    },
  }

  session = {
    async get<T>(key: string): Promise<T | null> {
      const result = await chrome.storage.session.get(key)
      return (result[key] as T) ?? null
    },

    async set<T>(key: string, value: T): Promise<void> {
      await chrome.storage.session.set({ [key]: value })
    },
  }

  headerRules = {
    add: async (rule: HeaderRule): Promise<string> => {
      const ruleId = this.ruleIdBase + this.ruleIdCounter++
      const id = `rule_${ruleId}`

      await chrome.declarativeNetRequest.updateDynamicRules({
        addRules: [
          {
            id: ruleId,
            priority: 1,
            action: {
              type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
              requestHeaders: Object.entries(rule.headers).map(
                ([header, value]) => ({
                  header,
                  operation: chrome.declarativeNetRequest.HeaderOperation.SET,
                  value,
                })
              ),
            },
            condition: {
              urlFilter: rule.urlFilter,
              initiatorDomains: [chrome.runtime.id],
              resourceTypes: (rule.resourceTypes || [
                'xmlhttprequest',
              ]) as chrome.declarativeNetRequest.ResourceType[],
            },
          },
        ],
      })

      return id
    },

    remove: async (ruleId: string): Promise<void> => {
      const id = parseInt(ruleId.replace('rule_', ''), 10)
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [id],
      })
    },

    clear: async (): Promise<void> => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules()
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: rules.map(r => r.id),
      })
    },
  }

  downloads = {
    async download(blob: Blob, filename: string, saveAs = true): Promise<number> {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const chunks: string[] = []
      const chunkSize = 32 * 1024
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)))
      }
      const base64 = btoa(chunks.join(''))
      const mimeType = blob.type || 'application/octet-stream'
      const dataUrl = `data:${mimeType};base64,${base64}`

      const downloadId = await chrome.downloads.download({
        url: dataUrl,
        filename,
        saveAs,
      })
      return downloadId
    },
  }

  tabs = {
    async query(urlPattern: string): Promise<Array<{ id: number; url?: string }>> {
      const tabs = await chrome.tabs.query({ url: urlPattern })
      return tabs.filter(t => t.id !== undefined).map(t => ({ id: t.id!, url: t.url }))
    },

    async create(url: string, active = false): Promise<{ id: number }> {
      const tab = await chrome.tabs.create({ url, active })
      return { id: tab.id! }
    },

    async waitForLoad(tabId: number, timeout = 30000): Promise<void> {
      return new Promise((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener)
          reject(new Error('Tab load timeout'))
        }, timeout)

        const listener = (updatedTabId: number, info: chrome.tabs.TabChangeInfo) => {
          if (updatedTabId === tabId && info.status === 'complete') {
            clearTimeout(timeoutId)
            chrome.tabs.onUpdated.removeListener(listener)
            setTimeout(resolve, 1000)
          }
        }
        chrome.tabs.onUpdated.addListener(listener)
      })
    },

    async executeScript<T, A extends unknown[]>(
      tabId: number,
      func: (...args: A) => T | Promise<T>,
      args: A,
      options?: { world?: 'ISOLATED' | 'MAIN' }
    ): Promise<T> {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        world: options?.world ?? 'MAIN',
        func: func as (...args: unknown[]) => unknown,
        args: args as unknown[],
      })

      const result = results[0]?.result as T
      return result
    },
  }

  dom = {
    parseHTML: async (html: string): Promise<Document> => {
      const parser = new DOMParser()
      return parser.parseFromString(html, 'text/html')
    },

    querySelector: (doc: Document, selector: string): Element | null => {
      return doc.querySelector(selector)
    },

    querySelectorAll: (doc: Document, selector: string): Element[] => {
      return Array.from(doc.querySelectorAll(selector))
    },

    getTextContent: (element: Element): string => {
      return element.textContent || ''
    },

    getInnerHTML: (element: Element): string => {
      return element.innerHTML
    },
  }
}

export function createExtensionRuntime(config?: RuntimeConfig): ExtensionRuntime {
  return new ExtensionRuntime(config)
}
