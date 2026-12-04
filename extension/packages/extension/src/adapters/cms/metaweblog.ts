import { createLogger } from '../../lib/logger'
import {
  escapeXml,
  arrayBufferToBase64,
  parseXmlRpcUploadUrl,
  uploadImageByUrl as sharedUploadImageByUrl,
  processArticleImages as sharedProcessArticleImages,
  type XmlRpcCredentials,
  type ImageUploadResult,
} from './xmlrpc-utils'

const logger = createLogger('MetaWeblog')

interface MetaWeblogCredentials extends XmlRpcCredentials {
  endpoint?: string
}

function buildXmlRpcRequest(method: string, params: unknown[]): string {
  const paramXml = params.map(param => {
    if (typeof param === 'string') {
      return `<param><value><string>${escapeXml(param)}</string></value></param>`
    }
    if (typeof param === 'number') {
      return `<param><value><i4>${param}</i4></value></param>`
    }
    if (typeof param === 'boolean') {
      return `<param><value><boolean>${param ? 1 : 0}</boolean></value></param>`
    }
    if (typeof param === 'object' && param !== null) {
      return `<param><value><struct>${objectToXmlRpcStruct(param as Record<string, unknown>)}</struct></value></param>`
    }
    return `<param><value><string>${String(param)}</string></value></param>`
  }).join('')

  return `<?xml version="1.0"?><methodCall><methodName>${method}</methodName><params>${paramXml}</params></methodCall>`
}

function objectToXmlRpcStruct(obj: Record<string, unknown>): string {
  return Object.entries(obj).map(([key, value]) => {
    let valueXml: string
    if (typeof value === 'string') {
      valueXml = `<string>${escapeXml(value)}</string>`
    } else if (typeof value === 'number') {
      valueXml = `<i4>${value}</i4>`
    } else if (typeof value === 'boolean') {
      valueXml = `<boolean>${value ? 1 : 0}</boolean>`
    } else if (value instanceof Uint8Array) {
      valueXml = `<base64>${arrayBufferToBase64(value)}</base64>`
    } else {
      valueXml = `<string>${escapeXml(String(value))}</string>`
    }
    return `<member><name>${key}</name><value>${valueXml}</value></member>`
  }).join('')
}

function parseXmlRpcResponse(xml: string): { success: boolean; value?: unknown; error?: string } {
  if (xml.includes('<fault>')) {
    const faultMatch = xml.match(/<string>([^<]+)<\/string>/)
    return { success: false, error: faultMatch?.[1] || 'XML-RPC 错误' }
  }

  const stringMatch = xml.match(/<string>([^<]*)<\/string>/)
  if (stringMatch) {
    return { success: true, value: stringMatch[1] }
  }

  const intMatch = xml.match(/<int>([^<]*)<\/int>/)
  if (intMatch) {
    return { success: true, value: intMatch[1] }
  }

  const i4Match = xml.match(/<i4>([^<]*)<\/i4>/)
  if (i4Match) {
    return { success: true, value: i4Match[1] }
  }

  if (xml.includes('<array>') || xml.includes('<struct>')) {
    return { success: true, value: {} }
  }

  return { success: true }
}

function extractLatestPostId(xml: string): string | null {
  const postIdMatch = xml.match(/<name>postid<\/name>\s*<value>(?:<string>)?([^<]+)(?:<\/string>)?<\/value>/)
  return postIdMatch ? postIdMatch[1] : null
}

async function getLatestPostId(
  credentials: MetaWeblogCredentials,
  endpoint: string
): Promise<string | null> {
  try {
    const body = buildXmlRpcRequest('metaWeblog.getRecentPosts', [
      0,
      credentials.username,
      credentials.password,
      1,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return null
    }

    const xml = await response.text()
    return extractLatestPostId(xml)
  } catch {
    return null
  }
}

function getEndpoint(credentials: MetaWeblogCredentials): string {
  if (credentials.endpoint) {
    return credentials.endpoint
  }
  return credentials.url.replace(/\/$/, '') + '/xmlrpc.php'
}

export async function testConnection(credentials: MetaWeblogCredentials): Promise<{ success: boolean; error?: string }> {
  const endpoint = getEndpoint(credentials)

  try {
    const body = buildXmlRpcRequest('blogger.getUsersBlogs', [
      '',
      credentials.username,
      credentials.password,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    const result = parseXmlRpcResponse(xml)

    if (!result.success) {
      return { success: false, error: result.error }
    }

    return { success: true }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function uploadImage(
  credentials: MetaWeblogCredentials,
  imageData: Uint8Array,
  filename: string,
  mimeType: string
): Promise<{ success: boolean; url?: string; error?: string }> {
  const endpoint = getEndpoint(credentials)

  try {
    const mediaObject: Record<string, unknown> = {
      name: filename,
      type: mimeType,
      bits: imageData,
      bytes: imageData,
    }

    const methodName = 'metaWeblog.newMediaObject'

    const body = buildXmlRpcRequest(methodName, [
      0,
      credentials.username,
      credentials.password,
      mediaObject,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    return parseXmlRpcUploadUrl(xml)
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function uploadImageByUrl(
  credentials: MetaWeblogCredentials,
  imageUrl: string,
  signal?: AbortSignal
): Promise<ImageUploadResult | null> {
  return sharedUploadImageByUrl(logger, uploadImage, credentials, imageUrl, signal)
}

export async function processArticleImages(
  credentials: MetaWeblogCredentials,
  content: string,
  onProgress?: (current: number, total: number) => void,
  signal?: AbortSignal
): Promise<{ content: string; failedImages: number }> {
  return sharedProcessArticleImages(logger, uploadImage, credentials, content, onProgress, signal)
}

export async function publish(
  credentials: MetaWeblogCredentials,
  article: { title: string; content: string },
  options?: { draftOnly?: boolean; processImages?: boolean; onImageProgress?: (current: number, total: number) => void }
): Promise<{ success: boolean; postId?: string; postUrl?: string; message?: string; error?: string }> {
  const endpoint = getEndpoint(credentials)

  try {
    let content = article.content
    let failedImages = 0
    if (options?.processImages !== false) {
      logger.debug(' Processing images before publish...')
      const imageResult = await processArticleImages(credentials, content, options?.onImageProgress)
      content = imageResult.content
      failedImages = imageResult.failedImages
    }

    const post = {
      title: article.title,
      description: content,
      categories: [],
    }

    const body = buildXmlRpcRequest('metaWeblog.newPost', [
      '0',
      credentials.username,
      credentials.password,
      post,
      !options?.draftOnly,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    const result = parseXmlRpcResponse(xml)

    if (!result.success) {
      return { success: false, error: result.error }
    }

    const postId = String(result.value)
    const baseUrl = credentials.url.replace(/\/$/, '')
    const postUrl = options?.draftOnly
      ? `${baseUrl}/admin/manage-posts.php?cid=${postId}`
      : `${baseUrl}/archives/${postId}/`

    const message = failedImages > 0 ? `${failedImages} 张图片上传失败` : undefined
    return { success: true, postId, postUrl, message }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function uploadTypechoImage(
  credentials: MetaWeblogCredentials,
  imageData: Uint8Array,
  filename: string,
  mimeType: string
): Promise<{ success: boolean; url?: string; error?: string }> {
  const endpoint = credentials.url.replace(/\/$/, '') + '/action/xmlrpc'

  try {
    const mediaObject = {
      name: filename,
      type: mimeType,
      bits: imageData,
      bytes: imageData,
    }

    const body = buildXmlRpcRequest('metaWeblog.newMediaObject', [
      0,
      credentials.username,
      credentials.password,
      mediaObject,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    return parseXmlRpcUploadUrl(xml)
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function testTypechoConnection(credentials: MetaWeblogCredentials): Promise<{ success: boolean; error?: string }> {
  const endpoint = credentials.url.replace(/\/$/, '') + '/action/xmlrpc'

  try {
    const body = buildXmlRpcRequest('metaWeblog.getUsersBlogs', [
      '',
      credentials.username,
      credentials.password,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    const result = parseXmlRpcResponse(xml)

    if (!result.success) {
      return { success: false, error: result.error }
    }

    return { success: true }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function publishToTypecho(
  credentials: MetaWeblogCredentials,
  article: { title: string; content: string },
  options?: { draftOnly?: boolean; processImages?: boolean; onImageProgress?: (current: number, total: number) => void; signal?: AbortSignal }
): Promise<{ success: boolean; postId?: string; postUrl?: string; message?: string; error?: string }> {
  const endpoint = credentials.url.replace(/\/$/, '') + '/action/xmlrpc'

  const typechoCredentials = { ...credentials, endpoint }

  try {
    let content = article.content
    let failedImages = 0
    if (options?.processImages !== false) {
      logger.debug(' Processing images before publish...')
      const imageResult = await processArticleImages(typechoCredentials, content, options?.onImageProgress, options?.signal)
      content = imageResult.content
      failedImages = imageResult.failedImages
    }

    const post = {
      title: article.title,
      description: content.trim(),
    }

    const body = buildXmlRpcRequest('metaWeblog.newPost', [
      0,
      credentials.username,
      credentials.password,
      post,
      false,
    ])

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
      },
      body,
    })

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` }
    }

    const xml = await response.text()
    const result = parseXmlRpcResponse(xml)

    if (!result.success) {
      return { success: false, error: result.error }
    }

    let postId = String(result.value)
    const baseUrl = credentials.url.replace(/\/$/, '')

    if (!postId || postId === '0') {
      logger.debug('Typecho returned postId=0, fetching latest post...')
      const latestId = await getLatestPostId(credentials, endpoint)
      if (latestId) {
        postId = latestId
        logger.debug(`Got latest postId: ${postId}`)
      }
    }

    let postUrl: string
    if (postId && postId !== '0') {
      postUrl = `${baseUrl}/admin/write-post.php?cid=${postId}`
    } else {
      postUrl = `${baseUrl}/admin/manage-posts.php`
    }

    const message = failedImages > 0 ? `${failedImages} 张图片上传失败` : undefined
    return { success: true, postId, postUrl, message }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}
