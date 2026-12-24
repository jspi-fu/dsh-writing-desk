import type { Cookie, HeaderRule } from '../types'

export interface RuntimeInterface {
  readonly type: 'extension' | 'node'

  fetch(url: string, options?: RequestInit): Promise<Response>

  cookies: {
    get(domain: string): Promise<Cookie[]>
    set(cookie: Cookie): Promise<void>
    remove(name: string, domain: string): Promise<void>
  }

  getCookie?(domain: string, name: string): Promise<string | null>

  storage: {
    get<T>(key: string): Promise<T | null>
    set<T>(key: string, value: T): Promise<void>
    remove(key: string): Promise<void>
  }

  session: {
    get<T>(key: string): Promise<T | null>
    set<T>(key: string, value: T): Promise<void>
  }

  headerRules?: {
    add(rule: HeaderRule): Promise<string>
    remove(ruleId: string): Promise<void>
    clear(): Promise<void>
  }

  downloads?: {
    download(blob: Blob, filename: string, saveAs?: boolean): Promise<number>
  }

  tabs?: {
    query(urlPattern: string): Promise<Array<{ id: number; url?: string }>>
    create(url: string, active?: boolean): Promise<{ id: number }>
    waitForLoad(tabId: number, timeout?: number): Promise<void>
    executeScript<T, A extends unknown[]>(
      tabId: number,
      func: (...args: A) => T | Promise<T>,
      args: A,
      options?: { world?: 'ISOLATED' | 'MAIN' }
    ): Promise<T>
  }

  dom: {
    parseHTML(html: string): Promise<Document>
    querySelector(doc: Document, selector: string): Element | null
    querySelectorAll(doc: Document, selector: string): Element[]
    getTextContent(element: Element): string
    getInnerHTML(element: Element): string
  }
}

export type RuntimeFactory = (config?: RuntimeConfig) => RuntimeInterface

export interface RuntimeConfig {
  cookies?: Record<string, Cookie[]>
  timeout?: number
  userAgent?: string
}
