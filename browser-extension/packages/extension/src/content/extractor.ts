import { extractArticle as extractWithReader, ReaderResult } from '../lib/reader'
import { htmlToMarkdownNative, type PreprocessConfig } from '@wechatsync/core'
import { createLogger } from '../lib/logger'
import { preprocessContentDOM, preprocessForPlatform, cloneArticleContent, type PreprocessResult } from '../lib/content-processor'
import { initI18n, t } from '../lib/i18n'

initI18n()

const logger = createLogger('Extractor')

interface ExtractedArticle {
  title: string
  markdown: string
  html?: string
  summary?: string
  cover?: string
  source: {
    url: string
    platform: string
  }
  captureMethod?: 'selection'
}

function resolveCoverUrl(value: string): string | undefined {
  try {
    return new URL(value, window.location.href).href
  } catch {
    return undefined
  }
}

function pageCover(): string | undefined {
  const meta = document.querySelector(
    'meta[property="og:image"], meta[name="og:image"], meta[property="twitter:image"], meta[name="twitter:image"], meta[itemprop="image"]'
  )?.getAttribute('content')?.trim()
  if (meta) return resolveCoverUrl(meta)
  const link = document.querySelector('link[rel="image_src"]')?.getAttribute('href')?.trim()
  return link ? resolveCoverUrl(link) : undefined
}

async function extractArticle(): Promise<ExtractedArticle | null> {
  const article = await extractArticleContent()
  if (article && !article.cover) {
    const cover = pageCover()
    if (cover) article.cover = cover
  }
  return article
}

async function extractArticleContent(): Promise<ExtractedArticle | null> {
  const url = window.location.href

  if (url.includes('mp.weixin.qq.com')) {
    return extractWeixinArticle()
  }

  if (window.location.hostname.endsWith('.feishu.cn') || window.location.hostname.endsWith('.larksuite.com')) {
    const result = await extractFeishuArticle()
    if (result) return result
  }

  const siteConfig = findSiteConfig(window.location.hostname)
  if (siteConfig) {
    const result = extractWithSiteConfig(siteConfig)
    if (result) return result
  }

  return extractGenericArticle()
}

const SELECTION_HEADING_SELECTOR = 'h1,h2,h3,h4,h5,h6'

function findSelectionTitle(range: Range, fragment: HTMLElement): string {
  const insideHeading = fragment.querySelector(SELECTION_HEADING_SELECTOR)?.textContent?.trim()
  if (insideHeading) return insideHeading.slice(0, 500)

  const startNode = range.startContainer
  const startElement = startNode.nodeType === Node.ELEMENT_NODE
    ? startNode as Element
    : startNode.parentElement
  const ancestorHeading = startElement?.closest(SELECTION_HEADING_SELECTOR)?.textContent?.trim()
  if (ancestorHeading) return ancestorHeading.slice(0, 500)

  let nearest = ''
  for (const heading of Array.from(document.querySelectorAll<HTMLElement>(SELECTION_HEADING_SELECTOR))) {
    let headingBeforeRange = false
    try {
      headingBeforeRange = range.comparePoint(heading, 0) < 0
    } catch {
      headingBeforeRange = false
    }
    if (!headingBeforeRange) break
    const text = heading.textContent?.trim()
    if (text) nearest = text
  }
  if (nearest) return nearest.slice(0, 500)

  const pageTitle = (document.title || window.location.hostname).trim()
  return pageTitle.slice(0, 500)
}

function extractSelectionArticle(): ExtractedArticle | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null

  const range = selection.getRangeAt(0)
  const container = document.createElement('div')
  container.appendChild(range.cloneContents())
  container.querySelectorAll('script, style, noscript, template').forEach(node => node.remove())

  const html = container.innerHTML
  if (!html.trim()) return null

  const markdown = htmlToMarkdownNative(html).trim()
  if (!markdown) return null

  const title = findSelectionTitle(range, container)
  const cover = pageCover()
  const summary = document.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute('content')?.trim()

  return {
    title,
    markdown,
    html,
    summary: summary || undefined,
    cover: cover || undefined,
    source: {
      url: window.location.href,
      platform: window.location.hostname,
    },
    captureMethod: 'selection',
  }
}

function extractWeixinArticle(): ExtractedArticle | null {
  const title = document.querySelector('#activity-name')?.textContent?.trim()
  const contentEl = document.querySelector('#js_content')
  const cover = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
  const summary = document.querySelector('meta[property="og:description"]')?.getAttribute('content')

  if (!title || !contentEl) {
    return null
  }

  const clonedContent = cloneArticleContent(contentEl)
  preprocessContentDOM(clonedContent)
  const html = clonedContent.innerHTML
  return {
    title,
    markdown: htmlToMarkdownNative(html),
    html,
    summary: summary || undefined,
    cover: cover || undefined,
    source: {
      url: window.location.href,
      platform: 'weixin',
    },
  }
}

async function extractFeishuArticle(): Promise<ExtractedArticle | null> {
  try {
    const resp = await fetch(window.location.href, { credentials: 'include' })
    if (!resp.ok) return null

    const html = await resp.text()

    const marker = 'clientVars: Object('
    const start = html.indexOf(marker)
    if (start === -1) return null

    const jsonStart = html.indexOf('{', start + marker.length)
    if (jsonStart === -1) return null

    let depth = 0
    let inString = false
    let escape = false
    let jsonEnd = -1
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i]
      if (escape) { escape = false; continue }
      if (ch === '\\' && inString) { escape = true; continue }
      if (ch === '"') { inString = !inString; continue }
      if (inString) continue
      if (ch === '{') depth++
      else if (ch === '}') { depth--; if (depth === 0) { jsonEnd = i; break } }
    }
    if (jsonEnd === -1) return null

    const clientVars = JSON.parse(html.slice(jsonStart, jsonEnd + 1))
    if (!clientVars?.data) return null

    if (clientVars.data.block_map) {
      return extractFeishuDocx(clientVars.data.block_map)
    }

    if (clientVars.data.collab_client_vars) {
      return extractFeishuDoc(clientVars.data.collab_client_vars)
    }

    return null
  } catch (e) {
    logger.error('飞书文档提取失败', e)
    return null
  }
}

function extractFeishuDocx(blockMap: Record<string, any>): ExtractedArticle | null {
  const pageBlock = Object.values(blockMap).find((b: any) => b.data.type === 'page')
  if (!pageBlock) return null

  const titleTextData = pageBlock.data.title?.initialAttributedTexts?.text
  const title = (typeof titleTextData === 'string' ? titleTextData : titleTextData?.['0'])
    || getBlockText(pageBlock) || document.title
  const hostname = window.location.hostname

  const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  function renderRichText(block: any): string {
    const textData = block.data.text
    if (!textData) return ''
    const rawTextData = textData.initialAttributedTexts?.text
    const rawText = typeof rawTextData === 'string' ? rawTextData : (rawTextData?.['0'] ?? '')
    if (!rawText) return ''

    const apool = textData.apool
    if (!apool?.numToAttrib) return escapeHtml(rawText)

    const rawAttribs = textData.initialAttributedTexts?.attribs
    let attribs = ''
    if (typeof rawAttribs === 'string') {
      attribs = rawAttribs
    } else if (rawAttribs && typeof rawAttribs === 'object') {
      attribs = rawAttribs['0'] ?? Object.values(rawAttribs)[0] ?? ''
    }
    if (!attribs) return escapeHtml(rawText)

    const b36 = /[0-9a-z]/i
    const ops: { attrs: number[]; len: number }[] = []
    let parsePos = 0
    while (parsePos < attribs.length) {
      const ch = attribs[parsePos]
      if (ch === '*') {
        const currentAttrs: number[] = []
        while (parsePos < attribs.length && attribs[parsePos] === '*') {
          parsePos++
          let numStr = ''
          while (parsePos < attribs.length && b36.test(attribs[parsePos])) {
            numStr += attribs[parsePos++]
          }
          if (numStr) currentAttrs.push(parseInt(numStr, 36))
        }
        if (parsePos < attribs.length && attribs[parsePos] === '|') {
          parsePos++
          while (parsePos < attribs.length && b36.test(attribs[parsePos])) parsePos++
        }
        if (parsePos < attribs.length && (attribs[parsePos] === '+' || attribs[parsePos] === '=')) {
          parsePos++
          let lenStr = ''
          while (parsePos < attribs.length && b36.test(attribs[parsePos])) {
            lenStr += attribs[parsePos++]
          }
          const len = parseInt(lenStr, 36) || 0
          if (len > 0) ops.push({ attrs: currentAttrs, len })
        }
      } else if (ch === '|') {
        parsePos++
        while (parsePos < attribs.length && b36.test(attribs[parsePos])) parsePos++
        if (parsePos < attribs.length && (attribs[parsePos] === '+' || attribs[parsePos] === '=')) {
          parsePos++
          let lenStr = ''
          while (parsePos < attribs.length && b36.test(attribs[parsePos])) {
            lenStr += attribs[parsePos++]
          }
          const len = parseInt(lenStr, 36) || 0
          if (len > 0) ops.push({ attrs: [], len })
        }
      } else if (ch === '+' || ch === '=') {
        parsePos++
        let lenStr = ''
        while (parsePos < attribs.length && b36.test(attribs[parsePos])) {
          lenStr += attribs[parsePos++]
        }
        const len = parseInt(lenStr, 36) || 0
        if (len > 0) ops.push({ attrs: [], len })
      } else {
        parsePos++
      }
    }

    const linkMap: Record<string, string> = {}
    if (textData.links) {
      for (const [linkId, linkData] of Object.entries(textData.links as Record<string, any>)) {
        linkMap[linkId] = linkData.url || linkData.href || ''
      }
    }

    let pos = 0
    const htmlFragments: string[] = []
    for (const op of ops) {
      const segment = rawText.slice(pos, pos + op.len)
      pos += op.len
      if (!segment) continue

      let html = escapeHtml(segment)

      let isBold = false
      let isItalic = false
      let isInlineCode = false
      let isStrikethrough = false
      let isUnderline = false
      let linkUrl = ''
      let color = ''
      let bgColor = ''

      for (const attrIdx of op.attrs) {
        const attr = apool.numToAttrib[String(attrIdx)]
        if (!attr) continue
        const [key, value] = attr
        switch (key) {
          case 'bold': if (value === 'true') isBold = true; break
          case 'italic': if (value === 'true') isItalic = true; break
          case 'inlineCode': if (value === 'true') isInlineCode = true; break
          case 'strikethrough': if (value === 'true') isStrikethrough = true; break
          case 'underline': if (value === 'true') isUnderline = true; break
          case 'link-id': linkUrl = linkMap[value] || ''; break
          case 'textHighlight': bgColor = value; break
          case 'textColor': color = value; break
        }
      }

      if (isInlineCode) {
        html = `<code>${html}</code>`
      } else {
        if (isBold) html = `<strong>${html}</strong>`
        if (isItalic) html = `<em>${html}</em>`
        if (isStrikethrough) html = `<del>${html}</del>`
        if (isUnderline) html = `<u>${html}</u>`
      }

      const styles: string[] = []
      if (color) styles.push(`color:${color}`)
      if (bgColor) styles.push(`background-color:${bgColor}`)
      if (styles.length) html = `<span style="${styles.join(';')}">${html}</span>`

      if (linkUrl) html = `<a href="${escapeHtml(linkUrl)}">${html}</a>`

      htmlFragments.push(html)
    }

    if (pos < rawText.length) {
      htmlFragments.push(escapeHtml(rawText.slice(pos)))
    }

    return htmlFragments.join('')
  }

  function renderBlock(blockId: string): string {
    const block = blockMap[blockId]
    if (!block) return ''

    const type = block.data.type
    const richText = renderRichText(block)
    const children = block.data.children || []

    switch (type) {
      case 'page':
        return renderChildren(children)

      case 'text':
        if (!richText && !children.length) return ''
        if (children.length) {
          return `<p>${richText}</p>\n${renderChildren(children)}`
        }
        return `<p>${richText}</p>`

      case 'heading1': return `<h1>${richText}</h1>`
      case 'heading2': return `<h2>${richText}</h2>`
      case 'heading3': return `<h3>${richText}</h3>`
      case 'heading4': return `<h4>${richText}</h4>`
      case 'heading5': return `<h5>${richText}</h5>`
      case 'heading6': return `<h6>${richText}</h6>`

      case 'code': {
        const plainText = getBlockText(block) || ''
        return `<pre><code>${escapeHtml(plainText)}</code></pre>`
      }

      case 'quote':
      case 'callout': {
        if (children.length) {
          return `<blockquote>${richText ? `<p>${richText}</p>\n` : ''}${renderChildren(children)}</blockquote>`
        }
        return `<blockquote><p>${richText}</p></blockquote>`
      }

      case 'bullet':
      case 'bulletList': {
        const inner = children.length ? `${richText}\n${renderChildren(children)}` : richText
        return `<!--list:ul--><li>${inner}</li><!--/list:ul-->`
      }

      case 'ordered':
      case 'orderedList': {
        const inner = children.length ? `${richText}\n${renderChildren(children)}` : richText
        return `<!--list:ol--><li>${inner}</li><!--/list:ol-->`
      }

      case 'todoList': {
        const done = block.data.done === true
        const checkbox = done ? '&#9745; ' : '&#9744; '
        return `<p>${checkbox}${richText}</p>`
      }

      case 'divider':
        return '<hr>'

      case 'image': {
        const imageData = block.data.image || block.data
        const token = imageData.token || ''
        const src = imageData.url || imageData.src ||
          (token ? `https://${hostname}/space/api/box/stream/download/all/${token}/` : '')
        if (src) return `<img src="${escapeHtml(String(src))}">`
        return ''
      }

      case 'table': {
        return renderTable(block)
      }

      case 'table_cell': {
        if (children.length) return renderChildren(children)
        if (richText) return richText
        return ''
      }

      case 'grid': {
        if (children.length) {
          return `<div style="display:flex;gap:16px;">${children.map((cid: string) => renderBlock(cid)).join('')}</div>`
        }
        return ''
      }

      case 'grid_column': {
        if (children.length) {
          return `<div style="flex:1;">${renderChildren(children)}</div>`
        }
        return ''
      }

      case 'view':
      case 'file': {
        const fileName = block.data.file_name || block.data.name || '附件'
        return `<p>[${escapeHtml(String(fileName))}]</p>`
      }

      default:
        if (richText || children.length) {
          const parts: string[] = []
          if (richText) parts.push(`<p>${richText}</p>`)
          if (children.length) parts.push(renderChildren(children))
          return parts.join('\n')
        }
        return ''
    }
  }

  function renderChildren(childIds: string[]): string {
    const rendered = childIds.map(id => renderBlock(id)).filter(Boolean)
    const merged: string[] = []
    let i = 0
    while (i < rendered.length) {
      const item = rendered[i]
      if (item.startsWith('<!--list:ul-->')) {
        const lis: string[] = []
        while (i < rendered.length && rendered[i].startsWith('<!--list:ul-->')) {
          lis.push(rendered[i].replace('<!--list:ul-->', '').replace('<!--/list:ul-->', ''))
          i++
        }
        merged.push(`<ul>${lis.join('\n')}</ul>`)
      } else if (item.startsWith('<!--list:ol-->')) {
        const lis: string[] = []
        while (i < rendered.length && rendered[i].startsWith('<!--list:ol-->')) {
          lis.push(rendered[i].replace('<!--list:ol-->', '').replace('<!--/list:ol-->', ''))
          i++
        }
        merged.push(`<ol>${lis.join('\n')}</ol>`)
      } else {
        merged.push(item)
        i++
      }
    }
    return merged.join('\n')
  }

  function renderTable(block: any): string {
    const data = block.data
    const columnsId: string[] = data.columns_id || []
    const rowsId: string[] = data.rows_id || []
    const cellSet: Record<string, any> = data.cell_set || {}
    const children: string[] = data.children || []

    if (!columnsId.length || !rowsId.length) {
      if (children.length) return renderChildren(children)
      return ''
    }

    function getCellContent(rowId: string, colId: string): string {
      const cell = cellSet[`${rowId}:${colId}`] || cellSet[`${rowId}${colId}`]

      if (cell) {
        if (typeof cell === 'string' && blockMap[cell]) {
          return renderBlock(cell)
        }
        if (cell.block_id && blockMap[cell.block_id]) {
          return renderBlock(cell.block_id)
        }
        if (cell.id && blockMap[cell.id]) {
          return renderBlock(cell.id)
        }
        if (cell.children?.length) {
          return renderChildren(cell.children)
        }
        if (cell.text) {
          return renderRichText({ data: cell })
        }
      }

      return ''
    }

    const cellSetEmpty = Object.keys(cellSet).length === 0
    if (cellSetEmpty && children.length) {
      const numCols = columnsId.length
      const rows: string[] = []
      for (let r = 0; r < rowsId.length; r++) {
        const cells: string[] = []
        for (let c = 0; c < numCols; c++) {
          const idx = r * numCols + c
          const cellBlockId = children[idx]
          const content = cellBlockId ? renderBlock(cellBlockId) : ''
          cells.push(`<td>${content}</td>`)
        }
        rows.push(`<tr>${cells.join('')}</tr>`)
      }
      return `<table border="1" cellpadding="4" cellspacing="0">${rows.join('\n')}</table>`
    }

    const rows: string[] = []
    for (const rowId of rowsId) {
      const cells: string[] = []
      for (const colId of columnsId) {
        cells.push(`<td>${getCellContent(rowId, colId)}</td>`)
      }
      rows.push(`<tr>${cells.join('')}</tr>`)
    }

    return `<table border="1" cellpadding="4" cellspacing="0">${rows.join('\n')}</table>`
  }

  const children = pageBlock.data.children || []
  const html = renderChildren(children)
  if (!html.trim()) return null

  const markdown = htmlToMarkdownNative(html)

  return {
    title,
    markdown,
    html,
    source: {
      url: window.location.href,
      platform: 'feishu',
    },
  }
}

function extractFeishuDoc(vars: {
  title?: string
  initialAttributedTexts?: { texts?: Record<string, string> }
  initialAttributedText?: { text?: string }
  apool?: { numToAttrib?: Record<string, [string, string]> }
}): ExtractedArticle | null {
  const title = vars.title || document.title
  const texts = vars.initialAttributedTexts?.texts
  const mainText = texts?.['0'] || vars.initialAttributedText?.text
  if (!mainText) return null

  const zoneIds: string[] = []
  if (vars.apool?.numToAttrib) {
    const entries = Object.entries(vars.apool.numToAttrib)
      .sort(([a], [b]) => Number(a) - Number(b))
    for (const [, [key, val]] of entries) {
      if (key === 'zoneId' && !zoneIds.includes(val)) {
        zoneIds.push(val)
      }
    }
  }

  const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const htmlParts: string[] = []
  let zoneIndex = 0
  for (const line of mainText.split('\n')) {
    if (line.trim() === '*') {
      if (texts && zoneIndex < zoneIds.length) {
        const zoneContent = texts[zoneIds[zoneIndex]]
        if (zoneContent?.trim()) {
          htmlParts.push(`<pre><code>${escapeHtml(zoneContent.trim())}</code></pre>`)
        }
        zoneIndex++
      }
      continue
    }
    if (!line.trim()) continue
    htmlParts.push(`<p>${escapeHtml(line)}</p>`)
  }

  const html = htmlParts.join('\n')
  if (!html.trim()) return null

  const markdown = htmlToMarkdownNative(html)

  return {
    title,
    markdown,
    html,
    source: {
      url: window.location.href,
      platform: 'feishu',
    },
  }
}

function getBlockText(block: any): string | undefined {
  const t = block.data?.text?.initialAttributedTexts?.text
  if (!t) return undefined
  return typeof t === 'string' ? t : t['0']
}

interface SiteExtractConfig {
  domains: string[]
  platform: string
  contentSelector: string
  titleSelectors?: string[]
  removeSelectors?: string[]
  unwrapHeadingSelectors?: string[]
}

const SITE_CONFIGS: SiteExtractConfig[] = [
  {
    domains: ['github.com'],
    platform: 'github',
    contentSelector: '.markdown-body',
    titleSelectors: ['[itemprop="name"] a', '.AppHeader-context-item-label'],
    removeSelectors: ['.anchor', 'a[aria-hidden="true"]', '[data-testid]', '.octicon', '.zeroclipboard-container', '.btn-octicon'],
    unwrapHeadingSelectors: ['.markdown-heading'],
  },
]

function findSiteConfig(hostname: string): SiteExtractConfig | undefined {
  return SITE_CONFIGS.find(config =>
    config.domains.some(domain =>
      hostname === domain || hostname.endsWith('.' + domain)
    )
  )
}

function extractWithSiteConfig(config: SiteExtractConfig): ExtractedArticle | null {
  const contentEl = document.querySelector(config.contentSelector) as HTMLElement
  if (!contentEl) return null

  let title: string | undefined
  if (config.titleSelectors) {
    for (const sel of config.titleSelectors) {
      const el = document.querySelector(sel)
      if (el?.textContent?.trim()) {
        title = el.textContent.trim()
        break
      }
    }
  }
  if (!title) {
    const h1 = contentEl.querySelector('h1')
    title = h1?.textContent?.trim()
      || document.querySelector('meta[property="og:title"]')?.getAttribute('content')
      || document.title
  }

  const clonedContent = cloneArticleContent(contentEl)
  for (const sel of config.removeSelectors || []) {
    clonedContent.querySelectorAll(sel).forEach(el => el.remove())
  }
  for (const sel of config.unwrapHeadingSelectors || []) {
    clonedContent.querySelectorAll(sel).forEach(wrapper => {
      const heading = wrapper.querySelector('h1, h2, h3, h4, h5, h6')
      if (heading) wrapper.replaceWith(heading)
    })
  }

  preprocessContentDOM(clonedContent)
  const html = clonedContent.innerHTML
  const cover = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
  const summary = document.querySelector('meta[property="og:description"]')?.getAttribute('content')
  return {
    title,
    markdown: htmlToMarkdownNative(html),
    html,
    summary: summary || undefined,
    cover: cover || undefined,
    source: {
      url: window.location.href,
      platform: config.platform,
    },
  }
}

function extractGenericArticle(): ExtractedArticle | null {
  const result = extractWithReader()

  if (result) {
    return readerResultToArticle(result)
  }

  return extractWithSelectors()
}

function readerResultToArticle(result: ReaderResult): ExtractedArticle {
  const tempDiv = document.createElement('div')
  tempDiv.innerHTML = result.content
  preprocessContentDOM(tempDiv)
  const processedHtml = tempDiv.innerHTML

  const markdown = htmlToMarkdownNative(processedHtml)

  return {
    title: result.title,
    markdown,
    html: processedHtml,
    summary: result.excerpt,
    cover: result.leadingImage || result.mainImage,
    source: {
      url: window.location.href,
      platform: result.extractor,
    },
  }
}

function extractWithSelectors(): ExtractedArticle | null {
  const selectors = {
    title: [
      'h1',
      'article h1',
      '.article-title',
      '.post-title',
      '[itemprop="headline"]',
    ],
    content: [
      'article',
      '.article-content',
      '.post-content',
      '.entry-content',
      '[itemprop="articleBody"]',
      'main',
    ],
  }

  let title: string | null = null
  for (const selector of selectors.title) {
    const el = document.querySelector(selector)
    if (el?.textContent?.trim()) {
      title = el.textContent.trim()
      break
    }
  }

  let html: string | null = null
  for (const selector of selectors.content) {
    const el = document.querySelector(selector)
    if (el?.innerHTML) {
      const clonedContent = cloneArticleContent(el)
      preprocessContentDOM(clonedContent)
      html = clonedContent.innerHTML
      break
    }
  }

  if (!title) {
    title = document.querySelector('meta[property="og:title"]')?.getAttribute('content')
      || document.title
  }

  if (!title || !html) {
    return null
  }

  const markdown = htmlToMarkdownNative(html)

  const cover = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
  const summary = document.querySelector('meta[property="og:description"]')?.getAttribute('content')

  return {
    title,
    markdown,
    html,
    summary: summary || undefined,
    cover: cover || undefined,
    source: {
      url: window.location.href,
      platform: 'selector',
    },
  }
}

function showLoading(): { remove: () => void } {
  const overlay = document.createElement('div')
  overlay.setAttribute('data-wechatsync-ui', '')
  overlay.style.cssText = `
    position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
    background: rgba(0,0,0,0.3); z-index: 2147483646;
    display: flex; align-items: center; justify-content: center;
  `
  overlay.innerHTML = `
    <div style="background:white;padding:20px 32px;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.15);display:flex;align-items:center;gap:12px;">
      <div style="width:20px;height:20px;border:3px solid #e5e5e5;border-top-color:#07c160;border-radius:50%;animation:wcs-spin 0.8s linear infinite;"></div>
      <span style="font-size:14px;color:#333;">${t('正在提取文章内容...')}</span>
    </div>
    <style>@keyframes wcs-spin { to { transform: rotate(360deg); } }</style>
  `
  document.body.appendChild(overlay)
  return { remove: () => overlay.remove() }
}

function preprocessForMultiplePlatformsLocal(
  rawHtml: string,
  platformIds: string[],
  configs: Record<string, PreprocessConfig>
): Record<string, PreprocessResult> {
  const results: Record<string, PreprocessResult> = {}

  for (const platformId of platformIds) {
    const config = configs[platformId]
    if (config) {
      results[platformId] = preprocessForPlatform(rawHtml, config)
    } else {
      const tempDiv = document.createElement('div')
      tempDiv.innerHTML = rawHtml
      preprocessContentDOM(tempDiv)
      const html = tempDiv.innerHTML
      results[platformId] = {
        html,
        markdown: htmlToMarkdownNative(html),
      }
    }
  }

  return results
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'EXTRACT_SELECTION') {
    try {
      sendResponse({ article: extractSelectionArticle() })
    } catch (e) {
      logger.error('选区提取失败', e)
      sendResponse({ article: null })
    }
    return true
  }

  if (message.type === 'EXTRACT_ARTICLE') {
    const url = window.location.href
    if (url.includes('mp.weixin.qq.com/cgi-bin/appmsg') || url.includes('mp.weixin.qq.com/s')) {
      return false
    }
    const loading = showLoading()
    ;(async () => {
      try {
        const article = await extractArticle()
        loading.remove()
        sendResponse({ article })
      } catch {
        loading.remove()
        sendResponse({ article: null })
      }
    })()
    return true
  }

  if (message.type === 'PREPROCESS_FOR_PLATFORMS') {
    const { rawHtml, platforms, configs } = message.payload as {
      rawHtml: string
      platforms: string[]
      configs: Record<string, PreprocessConfig>
    }
    const platformContents = preprocessForMultiplePlatformsLocal(rawHtml, platforms, configs)
    sendResponse({ platformContents })
  }

  return true
})
