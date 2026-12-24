import { markdownToHtml } from '@wechatsync/core'
import { createLogger } from '../lib/logger'
import { t } from '../lib/i18n'
import {
  assembleShards,
  decodeUtf8,
  inlineImageRefs,
  mapDispatchResults,
  type ContentResponse,
  type DispatchResultRow,
  type TaskMeta,
} from './protocol'
import type { PendingSyncTask } from './task-presentation'

const logger = createLogger('DeliveryPipeline')

const SHARD_RETRIES = 2

type PerformSync = typeof import('../background/sync-service').performSync

export interface TaskPresentation {
  stage(task: Omit<PendingSyncTask, 'syncId' | 'at'>, syncId: string): Promise<void>
  clear(syncId: string): Promise<void>
}

export interface DeliveryDeps {
  transport: {
    request<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>
  }
  performSync: PerformSync
  generateSyncId: () => string
  presentation: TaskPresentation
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export class DeliveryPipeline {
  private readonly transport: DeliveryDeps['transport']
  private readonly performSync: PerformSync
  private readonly generateSyncId: () => string
  private readonly presentation: TaskPresentation
  private processing = false

  constructor(deps: DeliveryDeps) {
    this.transport = deps.transport
    this.performSync = deps.performSync
    this.generateSyncId = deps.generateSyncId
    this.presentation = deps.presentation
  }

  async processPendingTasks(): Promise<void> {
    if (this.processing) return
    this.processing = true
    try {
      for (;;) {
        const response = await this.transport.request<{ tasks?: unknown }>('tasks')
        const tasks = Array.isArray(response.tasks) ? response.tasks.filter(isRecord) as unknown as TaskMeta[] : []
        if (!tasks.length) break
        for (const meta of tasks) {
          await this.runTask(meta)
        }
      }
    } catch (error) {
      logger.debug('Task pull unavailable:', error)
    } finally {
      this.processing = false
    }
  }

  async runTask(meta: TaskMeta): Promise<void> {
    const operationId = meta.operationId
    try {
      const claimed = await this.transport.request<{ task?: TaskMeta }>('claim', { operationId })
      const task = (isRecord(claimed.task) ? claimed.task : meta) as TaskMeta
      const platforms = Array.isArray(task.platforms) ? task.platforms : []
      if (!platforms.length) throw new Error(t('任务没有可投递的平台'))

      const articleBytes = await this.fetchBlob(operationId, 'article', Math.max(1, task.article?.shards ?? 1))
      const images = new Map<string, { bytes: Uint8Array; mime: string }>()
      for (const image of task.images ?? []) {
        try {
          images.set(image.ref, {
            bytes: await this.fetchBlob(operationId, image.ref, Math.max(1, image.shards)),
            mime: image.mime || 'application/octet-stream',
          })
        } catch (error) {
          logger.warn(`Image shard fetch failed (${image.ref}), keeping raw ref:`, error)
        }
      }
      const markdown = inlineImageRefs(decodeUtf8(articleBytes), images)
      const html = task.articleHtml
        ? inlineImageRefs(decodeUtf8(await this.fetchBlob(operationId, 'article-html', Math.max(1, task.articleHtml.shards))), images)
        : ''
      await this.dispatchArticle(task, markdown, html, platforms, images)
      logger.debug(`Task dispatched: ${operationId}`)
    } catch (error) {
      const message = ((error as Error).message || String(error)).slice(0, 200)
      logger.warn(`Task failed (${operationId}):`, message)
      const platforms = Array.isArray(meta.platforms) ? meta.platforms.filter(p => typeof p === 'string') : []
      if (!platforms.length) return
      await this.writeDispatchReceipt(operationId, meta.itemId, platforms.map(platform => ({ platform, ok: false, error: message }))).catch(() => {})
    }
  }

  private async fetchBlob(operationId: string, name: string, shards: number): Promise<Uint8Array> {
    const parts: string[] = []
    for (let shard = 0; shard < shards; shard += 1) {
      let lastError: Error | null = null
      for (let attempt = 0; attempt <= SHARD_RETRIES; attempt += 1) {
        try {
          const response = await this.transport.request<ContentResponse>('content', { operationId, name, shard })
          if (response.ok !== true || typeof response.data !== 'string') throw new Error(t('分片拉取失败'))
          parts.push(response.data)
          lastError = null
          break
        } catch (error) {
          lastError = error instanceof Error ? error : new Error(String(error))
        }
      }
      if (lastError) throw lastError
    }
    return assembleShards(parts)
  }

  private async dispatchArticle(
    task: TaskMeta,
    markdown: string,
    html: string,
    platforms: string[],
    images: Map<string, { bytes: Uint8Array; mime: string }>,
  ): Promise<void> {
    let htmlContent = html
    if (!htmlContent) {
      try {
        htmlContent = markdownToHtml(markdown)
      } catch (error) {
        logger.error('Markdown conversion failed:', error)
        htmlContent = markdown.replace(/\n/g, '<br>')
      }
    }

    const tags = Array.isArray(task.tags)
      ? [...new Set(task.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).map(tag => tag.trim()))]
      : []

    const article = {
      title: task.title || t('工作台投递'),
      content: htmlContent,
      html: htmlContent,
      markdown,
      cover: task.cover && images.get(task.cover) ? inlineImageRefs(task.cover, images) : undefined,
      digest: task.digest || undefined,
      tags,
      coverCrops: task.coverCrops
        ? {
            ...(task.coverCrops.head ? { head: { ...task.coverCrops.head } } : {}),
            ...(task.coverCrops.card ? { card: { ...task.coverCrops.card } } : {}),
          }
        : undefined,
    } as const
    const syncId = this.generateSyncId()

    try {
      const staged: Omit<PendingSyncTask, 'syncId' | 'at'> = {
        ...(task.itemId ? { operationId: task.operationId } : {}),
        ...(task.itemId ? { itemId: task.itemId } : {}),
        title: task.title || article.title,
        platforms,
        article: {
          title: article.title,
          markdown,
          content: htmlContent,
          ...(article.cover ? { cover: article.cover } : {}),
          ...(article.digest ? { digest: article.digest } : {}),
          ...(article.coverCrops ? { coverCrops: article.coverCrops } : {}),
        },
      }
      await this.presentation.stage(staged, syncId)
    } catch (error) {
      logger.error('Failed to stage pending sync task:', error)
    }

    try {
      const { results } = await this.performSync(
        article,
        platforms,
        { source: 'bridge', syncId },
        {
          onResult: (result) => {
            chrome.runtime.sendMessage({
              type: 'SYNC_PROGRESS',
              payload: { result },
              syncId,
            }).catch(() => {})
          },
          onImageProgress: (platform, current, total) => {
            chrome.runtime.sendMessage({
              type: 'IMAGE_PROGRESS',
              payload: { platform, current, total },
              syncId,
            }).catch(() => {})
          },
          onDetailProgress: (progress) => {
            chrome.runtime.sendMessage({
              type: 'SYNC_DETAIL_PROGRESS',
              payload: progress,
              syncId,
            }).catch(() => {})
          },
        },
      )
      const rows = mapDispatchResults(platforms, results) as DispatchResultRow[]
      await this.writeDispatchReceipt(task.operationId, task.itemId, rows)
    } finally {
      await this.presentation.clear(syncId)
    }
  }

  private async writeDispatchReceipt(operationId: string, itemId: string, results: DispatchResultRow[]): Promise<void> {
    await this.transport.request('receipt', { payload: { operationId, itemId, results } })
  }
}
