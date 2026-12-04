import type { Article, AuthResult, SyncResult, PlatformMeta } from '../../types'
import type { PublishOptions } from '../types'
import { CodeAdapter } from '../code-adapter'
import { htmlToMarkdown } from '../../lib/turndown'
import { createLogger } from '../../lib/logger'
import { parseMarkdownImages } from '../../lib/markdown-images'
import JSZip from 'jszip'

const logger = createLogger('ZipDownload')

export class ZipDownloadAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'zip-download',
    name: 'Markdown 压缩包',
    icon: 'https://cdn-icons-png.flaticon.com/512/337/337946.png',
    homepage: '',
    capabilities: ['article'],
  }

  async checkAuth(): Promise<AuthResult> {
    return {
      isAuthenticated: true,
    }
  }

  async publish(article: Article, options?: PublishOptions): Promise<SyncResult> {
    try {
      const zip = new JSZip()
      const imgFolder = zip.folder('images')!

      let markdown = article.markdown || htmlToMarkdown(article.html || '')

      if (!markdown.trim()) {
        return this.createResult(false, {
          error: '文章内容为空',
        })
      }

      const title = article.title || '未命名文章'
      if (!markdown.startsWith('# ')) {
        markdown = `# ${title}\n\n${markdown}`
      }

      const { processedMarkdown, imageCount } = await this.processImagesForZip(
        markdown,
        imgFolder,
        options?.onImageProgress
      )

      zip.file('article.md', processedMarkdown)

      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      })

      const filename = this.sanitizeFilename(title) + '.zip'

      if (!this.runtime.downloads) {
        return this.createResult(false, {
          error: '当前环境不支持下载功能',
        })
      }

      const downloadId = await this.runtime.downloads.download(blob, filename, true)
      logger.info(`Download started: ${filename}, id: ${downloadId}`)

      return this.createResult(true, {
        postId: String(downloadId),
        postUrl: '',
        message: `已下载 ${filename}（${imageCount} 张图片）`,
      })
    } catch (error) {
      logger.error('ZIP download failed:', error)
      return this.createResult(false, {
        error: (error as Error).message,
      })
    }
  }

  private async processImagesForZip(
    markdown: string,
    imgFolder: JSZip,
    onProgress?: (current: number, total: number) => void
  ): Promise<{ processedMarkdown: string; imageCount: number }> {
    const matches = parseMarkdownImages(markdown)

    if (matches.length === 0) {
      return { processedMarkdown: markdown, imageCount: 0 }
    }

    logger.info(`Found ${matches.length} images to process`)

    const timestamp = Math.floor(Date.now() / 1000)

    let processedMarkdown = markdown
    let imageIndex = 0
    let completed = 0
    const urlToFilename = new Map<string, string>()

    const uniqueUrls: string[] = []
    for (const { src } of matches) {
      if (src.startsWith('data:')) {
        logger.debug('Skipping data URI image')
        continue
      }
      if (!urlToFilename.has(src)) {
        urlToFilename.set(src, '')
        uniqueUrls.push(src)
      }
    }

    if (uniqueUrls.length === 0) {
      return { processedMarkdown: markdown, imageCount: 0 }
    }

    const downloadOne = async (src: string) => {
      try {
        const response = await this.runtime.fetch(src, {
          credentials: 'omit',
        })

        if (!response.ok) {
          logger.warn(`Failed to download image: ${src}, status: ${response.status}`)
          return
        }

        const blob = await response.blob()
        const ext = this.getImageExtension(src, blob.type)
        imageIndex++
        const filename = `image_${timestamp}_${String(imageIndex).padStart(3, '0')}.${ext}`

        imgFolder.file(filename, blob)
        urlToFilename.set(src, filename)

        logger.debug(`Downloaded image: ${filename}`)
      } catch (error) {
        logger.warn(`Failed to download image: ${src}`, error)
      } finally {
        completed++
        onProgress?.(completed, uniqueUrls.length)
      }
    }

    const runPool = async (limit: number) => {
      let cursor = 0
      const workers = Array.from({ length: Math.min(limit, uniqueUrls.length) }, async () => {
        while (cursor < uniqueUrls.length) {
          const current = cursor
          cursor++
          await downloadOne(uniqueUrls[current])
        }
      })
      await Promise.all(workers)
    }

    await runPool(4)

    for (const { full, alt, src } of matches) {
      const filename = urlToFilename.get(src)
      if (filename) {
        processedMarkdown = processedMarkdown.replace(full, `![${alt}](images/${filename})`)
      }
    }

    return {
      processedMarkdown,
      imageCount: Array.from(urlToFilename.values()).filter(Boolean).length,
    }
  }

  private getImageExtension(url: string, mimeType: string): string {
    const mimeMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
      'image/bmp': 'bmp',
      'image/x-icon': 'ico',
    }

    if (mimeType && mimeMap[mimeType]) {
      return mimeMap[mimeType]
    }

    const urlMatch = url.match(/\.(png|jpe?g|gif|webp|svg|bmp|ico)(?:\?|$)/i)
    if (urlMatch) {
      return urlMatch[1].toLowerCase().replace('jpeg', 'jpg')
    }

    return 'png'
  }

  private sanitizeFilename(name: string): string {
    return name
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/[\x00-\x1f]/g, '')
      .replace(/\.+$/, '')
      .trim()
      .slice(0, 200)
      || 'article'
  }
}
