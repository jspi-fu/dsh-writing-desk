export interface CoverCrop {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface CoverCrops {
  head?: CoverCrop
  card?: CoverCrop
}

export interface Article {
  title: string
  markdown: string
  html?: string
  summary?: string
  cover?: string
  coverCrops?: CoverCrops
  tags?: string[]
  category?: string
  source?: {
    url: string
    platform: string
  }
}

export interface SyncResult {
  platform: string
  success: boolean
  postId?: string
  postUrl?: string
  draftOnly?: boolean
  error?: string
  message?: string
  timestamp: number
}

export interface AuthResult {
  isAuthenticated: boolean
  username?: string
  userId?: string
  avatar?: string
  error?: string
}

export type PlatformCapability =
  | 'article'
  | 'draft'
  | 'image_upload'
  | 'categories'
  | 'tags'
  | 'cover'
  | 'schedule'

export interface PlatformMeta {
  id: string
  name: string
  icon: string
  homepage: string
  capabilities: PlatformCapability[]
}

export interface Cookie {
  name: string
  value: string
  domain: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
}

export interface HeaderRule {
  id?: string
  urlFilter: string
  headers: Record<string, string>
  resourceTypes?: string[]
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: BodyInit | Record<string, unknown>
  timeout?: number
}
