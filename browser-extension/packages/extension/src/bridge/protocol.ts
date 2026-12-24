import type { CoverCrops } from '@wechatsync/core'

export const HOST_NAME = 'app.dswritesync.plugin'

export const NM_CHUNK_B64 = 800_000

export interface NmResponse {
  ok: boolean
  error?: string
}

export interface TaskMeta {
  operationId: string
  itemId: string
  title: string
  platforms: string[]
  article: { shards: number }
  articleHtml?: { shards: number }
  cover?: string
  digest?: string
  tags?: string[]
  coverCrops?: CoverCrops
  images: Array<{ ref: string; mime: string; shards: number }>
}

export interface ContentResponse extends NmResponse {
  name?: string
  shard?: number
  shards?: number
  mime?: string
  data?: string
}

export interface DispatchResultRow {
  platform: string
  platformName?: string
  ok: boolean
  url?: string
  warning?: string
  error?: string
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function assembleShards(parts: string[]): Uint8Array {
  return base64ToBytes(parts.join(''))
}

export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

export function inlineImageRefs(markdown: string, images: Map<string, { bytes: Uint8Array; mime: string }>): string {
  let content = markdown
  for (const [ref, image] of images) {
    if (!ref || !content.includes(ref)) continue
    let binary = ''
    const { bytes } = image
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    const dataUri = `data:${image.mime};base64,${btoa(binary)}`
    content = content.split(ref).join(dataUri)
  }
  return content
}

export function mapDispatchResults(
  platforms: string[],
  rows: unknown,
): DispatchResultRow[] {
  const list = Array.isArray(rows) ? rows : (Array.isArray((rows as { results?: unknown[] })?.results) ? (rows as { results: unknown[] }).results : [])
  return platforms.map((platform) => {
    const row = list.find((candidate: unknown) =>
      typeof candidate === 'object' && candidate !== null && (candidate as { platform?: unknown }).platform === platform)
    const typed = row as { success?: unknown; postUrl?: unknown; error?: unknown; message?: unknown; platformName?: unknown } | undefined
    const mapped: DispatchResultRow = { platform, ok: typed?.success === true }
    if (typeof typed?.platformName === 'string' && typed.platformName) mapped.platformName = typed.platformName.slice(0, 100)
    if (typeof typed?.postUrl === 'string' && typed.postUrl) mapped.url = typed.postUrl
    // 微信仅在封面被跳过时返回 message；其它平台的 message 可能只是普通成功提示。
    if (platform === 'weixin' && mapped.ok && typeof typed?.message === 'string' && typed.message.trim()) {
      mapped.warning = typed.message.trim().slice(0, 200)
    }
    if (typed?.success !== true) {
      mapped.error = typeof typed?.error === 'string' && typed.error ? typed.error : 'no result'
    }
    return mapped
  })
}
