import { CodeAdapter, type ImageUploadResult } from '../code-adapter'
import type { Article, AuthResult, SyncResult, PlatformMeta } from '../../types'
import type { PublishOptions } from '../types'
import { createLogger } from '../../lib/logger'

const logger = createLogger('Woshipm')

export class WoshipmAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'woshipm',
    name: '人人都是产品经理',
    icon: 'https://www.woshipm.com/favicon.ico',
    homepage: 'https://www.woshipm.com',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  readonly preprocessConfig = {
    outputFormat: 'html' as const,
    removeEmptyLines: true,
  }

  private jltoken: string = ''

  private readonly HEADER_RULES = [
    {
      urlFilter: '*://woshipm.com/wp-admin/admin-ajax.php*',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      resourceTypes: ['xmlhttprequest'],
    },
    {
      urlFilter: '*://woshipm.com/api2/*',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      resourceTypes: ['xmlhttprequest'],
    },
    {
      urlFilter: '*://woshipm.com/tensorflow/upyun/upload*',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      resourceTypes: ['xmlhttprequest'],
    },
  ]

  async checkAuth(): Promise<AuthResult> {
    try {
      const pageResponse = await this.runtime.fetch('https://www.woshipm.com/writing', {
        method: 'GET',
        credentials: 'include',
      })

      const pageText = await pageResponse.text()

      const jltokenMatch = pageText.match(/"jltoken"\s*:\s*"([^"]+)"/)
      if (jltokenMatch) {
        this.jltoken = jltokenMatch[1]
        logger.debug('Found jltoken')
      }

      const uidMatch = pageText.match(/var\s+userSettings\s*=\s*\{[^}]*"uid"\s*:\s*"(\d+)"/)
      if (!uidMatch) {
        return { isAuthenticated: false }
      }

      const uid = uidMatch[1]

      const response = await this.runtime.fetch(
        `https://www.woshipm.com/api2/user/profile?uid=${uid}`,
        {
          method: 'GET',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        }
      )

      const data = await response.json() as {
        CODE?: number
        RESULT?: {
          userInfoVo?: {
            uid?: number
            nickName?: string
            avartar?: string
          }
        }
      }

      if (data.CODE === 200 && data.RESULT?.userInfoVo?.uid) {
        return {
          isAuthenticated: true,
          userId: String(data.RESULT.userInfoVo.uid),
          username: data.RESULT.userInfoVo.nickName,
          avatar: data.RESULT.userInfoVo.avartar,
        }
      }

      return { isAuthenticated: false }
    } catch (error) {
      logger.debug('checkAuth: not logged in -', error)
      return { isAuthenticated: false, error: (error as Error).message }
    }
  }

  async publish(article: Article, options?: PublishOptions): Promise<SyncResult> {
    return this.withHeaderRules(this.HEADER_RULES, async () => {
      logger.info('Starting publish...')

      const images = await this.processImagesWithReport(
        article.html || '',
        (src) => this.uploadImageByUrl(src),
        {
          skipPatterns: ['woshipm.com', 'image.woshipm.com'],
          onProgress: options?.onImageProgress,
        }
      )

      const createResponse = await this.runtime.fetch(
        'https://www.woshipm.com/wp-admin/admin-ajax.php',
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: new URLSearchParams({
            action: 'add_draft',
            post_title: article.title,
            post_content: images.content,
          }),
        }
      )

      const responseText = await createResponse.text()
      logger.debug('Create draft response:', createResponse.status, responseText.substring(0, 300))

      if (!createResponse.ok) {
        throw new Error(`创建草稿失败: ${createResponse.status} - ${responseText}`)
      }

      let createData: { post_id?: string | number; url?: string; success?: boolean; error?: string }
      try {
        createData = JSON.parse(responseText)
      } catch {
        throw new Error(`创建草稿失败: 响应不是有效 JSON - ${responseText.substring(0, 100)}`)
      }

      if (!createData.post_id) {
        throw new Error(createData.error || '创建草稿失败: 无效响应')
      }

      const draftId = String(createData.post_id)
      const draftUrl = createData.url || `https://www.woshipm.com/writing?pid=${draftId}`

      logger.debug('Draft created:', draftId)

      return this.savedDraft(draftId, draftUrl, images)
    }).catch((error) => this.createResult(false, {
      error: (error as Error).message,
    }))
  }

  async uploadImage(file: Blob, filename?: string): Promise<string> {
    return this.uploadImageBinaryInternal(file, filename || 'image.png')
  }

  protected async uploadImageByUrl(src: string): Promise<ImageUploadResult> {
    const response = await fetch(src, { credentials: 'omit', signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`图片读取失败：${response.status}`)
    const name = src.startsWith('data:') ? 'image.png' : this.getFilenameFromUrl(src)
    const url = await this.uploadImageBinaryInternal(await response.blob(), name)
    return { url }
  }

  private async uploadImageBinaryInternal(file: Blob, filename: string): Promise<string> {
    const formData = new FormData()
    formData.append('action', 'wpuf_insert_image')
    formData.append('name', filename)
    formData.append('files', file, filename)

    const headers: Record<string, string> = {
      'Origin': 'https://www.woshipm.com',
      'Referer': 'https://www.woshipm.com/writing',
    }
    if (this.jltoken) {
      headers['jlstar'] = `Bearer ${this.jltoken}`
    }

    const response = await this.runtime.fetch('https://www.woshipm.com/tensorflow/upyun/upload', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
    })

    if (!response.ok) throw new Error(`图片转存失败：${response.status}`)
    const data = await response.json() as {
      data?: Array<{ url?: string }>
      error?: string
    }

    if (data.data && data.data.length > 0 && data.data[0].url) {
      logger.debug('Uploaded image:', filename, '->', data.data[0].url)
      return data.data[0].url
    }

    throw new Error(data.error || 'Failed to upload image')
  }

  private getFilenameFromUrl(url: string): string {
    try {
      const pathname = new URL(url).pathname
      const filename = pathname.split('/').pop() || 'image.png'
      return filename
    } catch {
      return 'image.png'
    }
  }
}
