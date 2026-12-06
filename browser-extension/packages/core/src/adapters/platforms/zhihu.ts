import { CodeAdapter, type ImageUploadResult } from '../code-adapter'
import type { Article, AuthResult, SyncResult, PlatformMeta } from '../../types'
import type { PublishOptions } from '../types'
import { createLogger } from '../../lib/logger'
import { NodeFilter, parseHTML } from 'linkedom/worker'
import md5Lib from 'js-md5'

const logger = createLogger('Zhihu')
const ZHIHU_EQUATION_URL = '//www.zhihu.com/equation?tex='
const LATEX_DELIMITERS = /(?<![\\$])(?:\$\$(?!\$)((?:\\[\s\S]|[^\\$])+?)\$\$(?!\$)|\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)(?<!\s)\$(?![$\d]))/g

const jsMd5 = md5Lib as unknown as (message: string | ArrayBuffer | Uint8Array) => string

export class ZhihuAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'zhihu',
    name: '知乎',
    icon: 'https://static.zhihu.com/static/favicon.ico',
    homepage: 'https://www.zhihu.com',
    capabilities: ['article', 'draft', 'image_upload', 'tags', 'cover'],
  }

  readonly preprocessConfig = {
    outputFormat: 'html' as const,
    removeSpecialTags: true,
    removeSpecialTagsWithParent: true,
    processCodeBlocks: true,
    convertSectionToDiv: true,
    removeTrailingBr: true,
    unwrapSingleChildContainers: true,
    unwrapNestedFigures: true,
    compactHtml: true,
    removeEmptyLines: true,
    removeEmptyDivs: true,
    removeNestedEmptyContainers: true,
  }

  private readonly HEADER_RULES = [
    {
      urlFilter: '*://www.zhihu.com/api/*',
      headers: { 'x-requested-with': 'fetch' },
      resourceTypes: ['xmlhttprequest'],
    },
    {
      urlFilter: '*://zhuanlan.zhihu.com/api/*',
      headers: { 'x-requested-with': 'fetch' },
      resourceTypes: ['xmlhttprequest'],
    },
    {
      urlFilter: '*://api.zhihu.com/*',
      headers: { 'x-requested-with': 'fetch' },
      resourceTypes: ['xmlhttprequest'],
    },
  ]

  async checkAuth(): Promise<AuthResult> {
    try {
      const response = await this.runtime.fetch('https://www.zhihu.com/api/v4/me', {
        method: 'GET',
        credentials: 'include',
        headers: {
          'x-requested-with': 'fetch',
        },
      })

      const data = await response.json() as {
        id?: string
        name?: string
        avatar_url?: string
      }

      if (data.id) {
        return {
          isAuthenticated: true,
          userId: data.id,
          username: data.name,
          avatar: data.avatar_url,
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

      const createResponse = await this.runtime.fetch('https://zhuanlan.zhihu.com/api/articles/drafts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-requested-with': 'fetch',
        },
        body: JSON.stringify({
          title: article.title,
          content: '',
          delta_time: 0,
        }),
      })

      const responseText = await createResponse.text()
      logger.debug('Create draft response:', createResponse.status, responseText.substring(0, 200))

      if (!createResponse.ok) {
        throw new Error(`创建草稿失败: ${createResponse.status} - ${responseText}`)
      }

      let createData: { id?: string }
      try {
        createData = JSON.parse(responseText)
      } catch {
        throw new Error(`创建草稿失败: 响应不是有效 JSON - ${responseText.substring(0, 100)}`)
      }

      if (!createData.id) {
        throw new Error('创建草稿失败: 无效响应')
      }

      const draftId = createData.id
      logger.debug('Draft created:', draftId)

      let content = article.html || ''

      content = await this.processImages(
        content,
        (src) => this.uploadImageByUrl(src),
        {
          skipPatterns: ['zhimg.com', 'pic1.zhimg.com', 'pic2.zhimg.com', 'pic3.zhimg.com', 'pic4.zhimg.com', ZHIHU_EQUATION_URL],
          onProgress: options?.onImageProgress,
        }
      )

      content = this.transformContent(content)

      const updateResponse = await this.runtime.fetch(
        `https://zhuanlan.zhihu.com/api/articles/${draftId}/draft`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-requested-with': 'fetch',
          },
          body: JSON.stringify({
            title: article.title,
            content: content,
          }),
        }
      )

      if (!updateResponse.ok) {
        const updateText = await updateResponse.text()
        logger.error('Update draft failed:', updateResponse.status, updateText)
        throw new Error(`更新草稿失败: ${updateResponse.status}`)
      }

      logger.debug('Draft updated, status:', updateResponse.status)

      const draftUrl = `https://zhuanlan.zhihu.com/p/${draftId}/edit`

      return this.createResult(true, {
        postId: draftId,
        postUrl: draftUrl,
        draftOnly: options?.draftOnly ?? true,
      })
    }).catch((error) => this.createResult(false, {
      error: (error as Error).message,
    }))
  }

  private transformContent(content: string): string {
    let result = content

    result = this.transformTables(result)

    result = result.replace(
      /<img([^>]+)src="([^"]+)"([^>]*)>/gi,
      (image, _before, src: string) => src.replace(/^https?:/i, '').startsWith(ZHIHU_EQUATION_URL)
        ? image
        : '<figure>' + image + '</figure>'
    )

    result = result.replace(
      /<pre><code class="language-(\w+)">/gi,
      '<pre lang="$1"><code>'
    )

    result = result.replace(/\s*data-(?!draft)[a-z-]+="[^"]*"/gi, '')
    result = result.replace(/\s*style="[^"]*"/gi, '')

    return this.transformLatex(result)
  }

  private transformLatex(html: string): string {
    if (!html.includes('$')) return html

    const { document } = parseHTML('')
    const container = document.createElement('div')
    container.innerHTML = html
    container.normalize()
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue?.includes('$') &&
          !node.parentElement?.closest('pre, code, kbd, samp, script, style, textarea')) {
        textNodes.push(node as Text)
      }
    }

    let changed = false
    for (const node of textNodes) {
      const text = node.data
      const fragment = document.createDocumentFragment()
      let cursor = 0
      for (const formula of text.matchAll(LATEX_DELIMITERS)) {
        const [match, blockLatex, inlineLatex] = formula
        const latex = blockLatex ?? inlineLatex
        if (!latex.trim()) continue

        const offset = formula.index
        const equation = document.createElement('img')
        equation.setAttribute('eeimg', blockLatex === undefined ? '1' : '2')
        equation.setAttribute('src', ZHIHU_EQUATION_URL + encodeURIComponent(latex))
        equation.setAttribute('alt', latex)
        fragment.append(text.slice(cursor, offset), equation)
        cursor = offset + match.length
      }
      if (cursor) {
        fragment.append(text.slice(cursor))
        node.replaceWith(fragment)
        changed = true
      }
    }
    return changed ? container.innerHTML : html
  }

  private transformTables(html: string): string {
    let result = html.replace(
      /<figure[^>]*>\s*(<table[\s\S]*?<\/table>)\s*<\/figure>/gi,
      '$1'
    )

    result = result.replace(
      /<table[^>]*>([\s\S]*?)<\/table>/gi,
      (_match, tableContent) => {
        const theadMatch = tableContent.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i)
        const tbodyMatch = tableContent.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)

        let headerRows = ''
        let bodyRows = ''

        if (theadMatch) {
          headerRows = theadMatch[1]
            .replace(/<td([^>]*)>/gi, '<th$1>')
            .replace(/<\/td>/gi, '</th>')
        }

        if (tbodyMatch) {
          bodyRows = tbodyMatch[1]
        } else {
          bodyRows = tableContent
            .replace(/<thead[^>]*>[\s\S]*?<\/thead>/gi, '')
            .replace(/<\/?tbody[^>]*>/gi, '')
        }

        if (!theadMatch) {
          const firstRowMatch = bodyRows.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i)
          if (firstRowMatch) {
            const firstRowContent = firstRowMatch[1]
            if (/<th[^>]*>/i.test(firstRowContent) && !/<td[^>]*>/i.test(firstRowContent)) {
              headerRows = firstRowMatch[0]
              bodyRows = bodyRows.replace(firstRowMatch[0], '')
            }
          }
        }

        return `<table data-draft-node="block" data-draft-type="table" data-size="normal" data-row-style="normal"><tbody>${headerRows}${bodyRows}</tbody></table>`
      }
    )

    return result
  }

  async uploadImage(file: Blob, _filename?: string): Promise<string> {
    return this.uploadImageBinaryInternal(file)
  }

  protected async uploadImageByUrl(src: string): Promise<ImageUploadResult> {
    if (src.startsWith('data:')) {
      logger.debug('Detected data URI, using binary upload')
      const blob = await (await fetch(src)).blob()
      const url = await this.uploadImageBinaryInternal(blob)
      return { url }
    }

    const response = await this.runtime.fetch('https://zhuanlan.zhihu.com/api/uploaded_images', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'x-requested-with': 'fetch',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        url: src,
        source: 'article',
      }),
    })

    const data = await response.json() as { src?: string; hash?: string }

    if (data.src) {
      return { url: data.src }
    }

    throw new Error('图片上传失败')
  }

  private async uploadImageBinaryInternal(file: Blob): Promise<string> {
    const buffer = await file.arrayBuffer()
    const imageHash = jsMd5(buffer)

    const tokenResponse = await this.runtime.fetch('https://api.zhihu.com/images', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_hash: imageHash,
        source: 'article',
      }),
    })

    const tokenData = await tokenResponse.json() as {
      upload_file: {
        state: number
        image_id: string
        object_key: string
      }
      upload_token: {
        access_id: string
        access_key: string
        access_token: string
      }
    }
    const uploadFile = tokenData.upload_file

    if (uploadFile.state === 1) {
      const imgDetail = await this.waitForImageReady(uploadFile.image_id)
      const objectKey = imgDetail.original_hash
      return `https://pic4.zhimg.com/${objectKey}`
    }

    const token = tokenData.upload_token
    await this.ossUpload(
      'https://zhihu-pics-upload.zhimg.com',
      uploadFile.object_key,
      file,
      token
    )

    let objectKey = uploadFile.object_key
    if (file.type === 'image/gif') {
      objectKey = objectKey + '.gif'
    }

    return `https://pic4.zhimg.com/${objectKey}`
  }

  private async waitForImageReady(imageId: string): Promise<{ original_hash: string }> {
    const maxRetries = 10
    for (let i = 0; i < maxRetries; i++) {
      const response = await this.runtime.fetch(`https://api.zhihu.com/images/${imageId}`, {
        credentials: 'include',
      })
      const data = await response.json() as { status?: string; original_hash?: string }

      if (data.status === 'completed' || data.original_hash) {
        return data as { original_hash: string }
      }

      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    throw new Error('Image processing timeout')
  }

  private async ossUpload(
    endpoint: string,
    objectKey: string,
    blob: Blob,
    token: { access_id: string; access_key: string; access_token: string }
  ): Promise<void> {
    const contentType = blob.type || 'application/octet-stream'
    const url = `${endpoint}/${objectKey}`

    const ossDate = new Date().toUTCString()
    const ossUserAgent = 'aliyun-sdk-js/6.8.0'

    const ossHeaders: Record<string, string> = {
      'x-oss-date': ossDate,
      'x-oss-security-token': token.access_token,
      'x-oss-user-agent': ossUserAgent,
    }
    const canonicalizedOSSHeaders = Object.keys(ossHeaders)
      .sort()
      .map(key => `${key}:${ossHeaders[key]}`)
      .join('\n')

    const bucket = 'zhihu-pics'
    const canonicalizedResource = `/${bucket}/${objectKey}`

    const stringToSign =
      'PUT\n' +
      '\n' +
      contentType + '\n' +
      ossDate + '\n' +
      canonicalizedOSSHeaders + '\n' +
      canonicalizedResource

    const signature = await this.hmacSha1Base64(token.access_key, stringToSign)
    const authorization = `OSS ${token.access_id}:${signature}`

    logger.debug('OSS stringToSign:', JSON.stringify(stringToSign))
    logger.debug('OSS authorization:', authorization)

    let ruleId: string | undefined
    try {
      if (this.runtime.headerRules) {
        ruleId = await this.runtime.headerRules.add({
          urlFilter: '*://zhihu-pics-upload.zhimg.com/*',
          headers: {
            'Origin': 'https://zhuanlan.zhihu.com',
            'Referer': 'https://zhuanlan.zhihu.com/',
          },
          resourceTypes: ['xmlhttprequest'],
        })
        logger.debug('Added header rule for OSS upload:', ruleId)
      }

      const response = await this.runtime.fetch(url, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'Authorization': authorization,
          'x-oss-date': ossDate,
          'x-oss-security-token': token.access_token,
          'x-oss-user-agent': 'aliyun-sdk-js/6.8.0',
        },
        body: blob,
      })

      if (!response.ok) {
        const text = await response.text()
        logger.error('OSS upload failed:', response.status, text)
        throw new Error(`OSS upload failed: ${response.status}`)
      }
      logger.debug('OSS upload success')
    } finally {
      if (ruleId && this.runtime.headerRules) {
        await this.runtime.headerRules.remove(ruleId)
        logger.debug('Removed header rule:', ruleId)
      }
    }
  }

  private async hmacSha1Base64(key: string, message: string): Promise<string> {
    const encoder = new TextEncoder()
    const keyData = encoder.encode(key)
    const messageData = encoder.encode(message)

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    )

    const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData)
    return btoa(String.fromCharCode(...new Uint8Array(signature)))
  }
}
