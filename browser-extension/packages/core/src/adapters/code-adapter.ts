import type { Article, AuthResult, SyncResult, PlatformMeta, HeaderRule } from '../types'
import type { RuntimeInterface } from '../runtime/interface'
import type { PlatformAdapter, PublishOptions } from './types'
import { parseMarkdownImages } from '../lib/markdown-images'

interface ProcessedImages {
  content: string
  retained: number
  missing: number
}

function remoteImage(src: string): URL | undefined {
  try {
    const url = new URL(src.startsWith('//') ? `https:${src}` : src)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : undefined
  } catch {
    return undefined
  }
}

export interface ImageUploadResult {
  url: string
  attrs?: Record<string, string | number>
}

export interface ImageProcessOptions {
  skipPatterns?: string[]
  onProgress?: (current: number, total: number) => void
}

export abstract class CodeAdapter implements PlatformAdapter {
  abstract readonly meta: PlatformMeta
  protected runtime!: RuntimeInterface

  async init(runtime: RuntimeInterface): Promise<void> {
    this.runtime = runtime
  }

  abstract checkAuth(): Promise<AuthResult>
  abstract publish(article: Article, options?: PublishOptions): Promise<SyncResult>

  protected async withHeaderRules<T>(
    rules: Array<Omit<HeaderRule, 'id'>>,
    fn: () => Promise<T>
  ): Promise<T> {
    const manager = this.runtime.headerRules
    if (!manager) return fn()
    const ids: string[] = []
    try {
      for (const rule of rules) ids.push(await manager.add(rule))
      return await fn()
    } finally {
      const removals = await Promise.allSettled(ids.map(id => manager.remove(id)))
      for (const removal of removals) {
        if (removal.status === 'rejected') throw removal.reason
      }
    }
  }

  protected async get<T = unknown>(url: string, headers?: Record<string, string>): Promise<T> {
    const response = await this.runtime.fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers,
    })
    return this.parseResponse<T>(response)
  }

  protected async postJson<T = unknown>(
    url: string,
    data: Record<string, unknown>,
    headers?: Record<string, string>
  ): Promise<T> {
    const response = await this.runtime.fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(data),
    })
    return this.parseResponse<T>(response)
  }

  protected async postForm<T = unknown>(
    url: string,
    data: Record<string, string>,
    headers?: Record<string, string>
  ): Promise<T> {
    const response = await this.runtime.fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      body: new URLSearchParams(data),
    })
    return this.parseResponse<T>(response)
  }

  protected async postMultipart<T = unknown>(
    url: string,
    formData: FormData,
    headers?: Record<string, string>
  ): Promise<T> {
    const response = await this.runtime.fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
    })
    return this.parseResponse<T>(response)
  }

  private async parseResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const text = await response.text()

    try {
      return JSON.parse(text) as T
    } catch {
      return text as T
    }
  }

  protected async processImages(
    content: string,
    uploadFn: (src: string) => Promise<ImageUploadResult>,
    options?: ImageProcessOptions
  ): Promise<string> {
    return (await this.processImagesWithReport(content, uploadFn, options)).content
  }

  protected async processImagesWithReport(
    content: string,
    uploadFn: (src: string) => Promise<ImageUploadResult>,
    options?: ImageProcessOptions
  ): Promise<ProcessedImages> {
    const { skipPatterns = [], onProgress } = options || {}

    const matches: { start: number; full: string; src: string; alt?: string; type: 'html' | 'markdown' }[] = []

    const htmlImgRegex = /<img[^>]+src=(?:"([^"]*)"|'([^']*)'|((?:https?:)?\/\/[^\s>"']+|data:[^\s>"']+))[^>]*>/gi
    let match
    while ((match = htmlImgRegex.exec(content)) !== null) {
      const src = match[1] || match[2] || match[3]
      if (src) matches.push({ start: match.index, full: match[0], src, type: 'html' })
    }

    let markdownCursor = 0
    for (const { full, src, alt } of parseMarkdownImages(content)) {
      const start = content.indexOf(full, markdownCursor)
      matches.push({ start, full, src, alt, type: 'markdown' })
      markdownCursor = start + full.length
    }
    matches.sort((left, right) => left.start - right.start)

    const uploaded = new Map<string, ImageUploadResult>()
    const unresolved = new Set<string>()
    for (const [index, { src }] of matches.entries()) {
      onProgress?.(index + 1, matches.length)
      const original = remoteImage(src)
      if (uploaded.has(src) || skipPatterns.some(pattern => pattern.includes('/')
        ? src.replace(/^https?:/i, '').startsWith(pattern)
        : original?.hostname === pattern || original?.hostname?.endsWith(`.${pattern}`))) continue
      try {
        const image = await uploadFn(src)
        const destination = remoteImage(image.url)
        if (destination && destination.href !== original?.href) {
          uploaded.set(src, image)
          unresolved.delete(src)
        } else {
          unresolved.add(src)
        }
      } catch {
        unresolved.add(src)
      }
      await this.delay(300)
    }

    let result = ''
    let cursor = 0
    for (const { start, full, src, alt, type } of matches) {
      const image = uploaded.get(src)
      if (!image || start < cursor) continue
      const attrs = Object.entries(image.attrs ?? {}).map(([key, value]) => ` ${key}="${value}"`).join('')
      const replacement = type === 'html' ? `<img src="${image.url}"${attrs} />` : `![${alt || ''}](${image.url})`
      result += content.slice(cursor, start) + replacement
      cursor = start + full.length
    }
    const retained = [...unresolved].filter(src => remoteImage(src)).length
    return { content: result + content.slice(cursor), retained, missing: unresolved.size - retained }
  }

  protected savedDraft(postId: string, postUrl: string, images: ProcessedImages): SyncResult {
    const problems = []
    if (images.retained) problems.push(`${images.retained} 张保留原链`)
    if (images.missing) problems.push(`${images.missing} 张缺图`)
    return this.createResult(!problems.length, {
      postId, postUrl, draftOnly: true,
      ...(problems.length ? { error: `草稿已保存，但图片未全部转存：${problems.join('，')}。请打开草稿核对，无需重新投递。` } : {}),
    })
  }

  protected async uploadImageByUrl(_src: string): Promise<ImageUploadResult> {
    throw new Error('uploadImageByUrl not implemented')
  }

  async uploadImage(file: Blob, _filename?: string): Promise<string> {
    const dataUri = await this.blobToDataUri(file)
    const result = await this.uploadImageByUrl(dataUri)
    return result.url
  }

  protected async blobToDataUri(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = reader.result
        if (typeof result === 'string') {
          resolve(result)
        } else {
          reject(new Error('Failed to read blob as data URI'))
        }
      }
      reader.onerror = () => reject(new Error('FileReader error'))
      reader.readAsDataURL(blob)
    })
  }

  protected async dataUriToBlob(dataUri: string): Promise<Blob> {
    const response = await fetch(dataUri)
    return response.blob()
  }

  protected delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  protected createResult(success: boolean, data?: Partial<SyncResult>): SyncResult {
    return {
      platform: this.meta.id,
      success,
      timestamp: Date.now(),
      ...data,
    }
  }
}
