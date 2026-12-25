import type { CoverCrops } from '@wechatsync/core'
import { createLogger } from '../lib/logger'

const logger = createLogger('TaskPresenter')

const PENDING_SYNC_TASK_KEY = 'pendingSyncTask'

export interface PendingSyncTask {
  operationId?: string
  itemId?: string
  title: string
  platforms: string[]
  article: {
    title: string
    markdown?: string
    content?: string
    cover?: string
    digest?: string
    tags?: string[]
    coverCrops?: CoverCrops
  }
  syncId: string
  at: number
}

type ExtensionContextInfo = { contextType: string; documentUrl?: string }

async function hasOpenExtensionPage(): Promise<boolean> {
  const runtime = chrome.runtime as unknown as {
    getContexts?: (filter: {
      contextTypes?: string[]
    }) => Promise<ExtensionContextInfo[]>
  }
  if (typeof runtime.getContexts !== 'function') return false
  try {
    const contexts = await runtime.getContexts({
      contextTypes: ['SIDE_PANEL'],
    })
    return contexts.some(context =>
      typeof context.documentUrl === 'string'
      && context.documentUrl.includes('src/popup/index.html'))
  } catch {
    return false
  }
}

async function presentSyncTask(): Promise<void> {
  if (!await hasOpenExtensionPage()) return
  chrome.runtime.sendMessage({ type: 'PANEL_NAVIGATE', path: '/dispatch' }).catch(() => {})
  chrome.runtime.sendMessage({ type: 'SYNC_TASK_QUEUED' }).catch(() => {})
}

export class TaskPresenter {
  async stage(task: Omit<PendingSyncTask, 'syncId' | 'at'>, syncId: string): Promise<void> {
    const record: PendingSyncTask = { ...task, syncId, at: Date.now() }
    await chrome.storage.local.set({ [PENDING_SYNC_TASK_KEY]: record })
    await presentSyncTask()
  }

  async clear(syncId: string): Promise<void> {
    try {
      const storage = await chrome.storage.local.get(PENDING_SYNC_TASK_KEY)
      const current = storage[PENDING_SYNC_TASK_KEY] as { syncId?: unknown } | undefined
      if (current?.syncId === syncId) {
        await chrome.storage.local.remove(PENDING_SYNC_TASK_KEY)
      }
    } catch (error) {
      logger.debug('Failed to clear pending sync task:', error)
    }
  }
}
