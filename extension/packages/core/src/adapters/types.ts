import type { Article, AuthResult, SyncResult, PlatformMeta } from '../types'
import type { RuntimeInterface } from '../runtime/interface'

export type OutputFormat = 'html' | 'markdown'

export interface PreprocessConfig {
  outputFormat: OutputFormat

  removeLinks?: boolean
  keepLinkDomains?: string[]

  removeIframes?: boolean
  removeComments?: boolean
  removeSpecialTags?: boolean
  removeSpecialTagsWithParent?: boolean
  removeSvgImages?: boolean

  processCodeBlocks?: boolean
  processLazyImages?: boolean

  removeEmptyElements?: boolean
  removeEmptyImages?: boolean
  removeDataAttributes?: boolean
  removeSrcset?: boolean
  removeSizes?: boolean

  convertSectionToDiv?: boolean
  convertSectionToP?: boolean

  removeTrailingBr?: boolean
  unwrapSingleChildContainers?: boolean
  unwrapSingleChildSpans?: boolean
  unwrapNestedFigures?: boolean
  flattenNestedBold?: boolean
  compactHtml?: boolean

  convertTablesToText?: boolean

  keepStyles?: boolean

  removeEmptyLines?: boolean
  removeEmptyDivs?: boolean
  removeNestedEmptyContainers?: boolean

  normalizeViaMarkdown?: boolean
}

export const DEFAULT_PREPROCESS_CONFIG: PreprocessConfig = {
  outputFormat: 'html',
  removeIframes: true,
  removeComments: true,
  removeSpecialTags: true,
  removeSvgImages: true,
  processCodeBlocks: true,
  processLazyImages: true,
  removeEmptyElements: true,
  removeDataAttributes: true,
  removeEmptyImages: true,
  removeSrcset: true,
  removeSizes: true,
  normalizeViaMarkdown: false,
}

export type ImageProgressCallback = (current: number, total: number) => void

export interface PublishOptions {
  draftOnly?: boolean
  onImageProgress?: ImageProgressCallback
}

export interface PlatformAdapter {
  readonly meta: PlatformMeta

  readonly preprocessConfig?: Partial<PreprocessConfig>

  init(runtime: RuntimeInterface): Promise<void>

  checkAuth(): Promise<AuthResult>

  publish(article: Article, options?: PublishOptions): Promise<SyncResult>

  uploadImage?(file: Blob, filename?: string): Promise<string>

  getCategories?(): Promise<Category[]>

  getDrafts?(): Promise<Draft[]>

  update?(postId: string, article: Article): Promise<SyncResult>

  delete?(postId: string): Promise<void>
}

export interface Category {
  id: string
  name: string
  parentId?: string
}

export interface Draft {
  id: string
  title: string
  updatedAt: number
}

export interface AdapterRegistryEntry {
  meta: PlatformMeta
  factory: (runtime: RuntimeInterface) => PlatformAdapter
  preprocessConfig?: Partial<PreprocessConfig>
}
