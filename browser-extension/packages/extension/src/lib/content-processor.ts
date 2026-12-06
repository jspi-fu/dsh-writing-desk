import { htmlToMarkdownNative, markdownToHtml, SOURCE_LINK_REMOVE_DOMAINS, SOURCE_LINK_REDIRECT_RULES, type PreprocessConfig } from '@wechatsync/core'
import { createLogger } from './logger'
import { detectCodeLang } from './code-language'
import { findInnerLineNumberColumns } from './line-number-columns'

const logger = createLogger('ContentProcessor')

export type { PreprocessConfig }

export interface PreprocessResult {
  html: string
  markdown: string
}

export function preprocessForPlatform(rawHtml: string, config: PreprocessConfig): PreprocessResult {
  const container = document.createElement('div')
  container.innerHTML = rawHtml

  if (config.processCodeBlocks) {
    processCodeBlocks(container)
  }

  if (config.removeComments) {
    removeComments(container)
  }

  if (config.removeIframes) {
    removeElements(container, ['iframe'])
  }

  if (config.removeSpecialTags) {
    if (config.removeSpecialTagsWithParent) {
      removeElementsWithParent(container, ['mpprofile', 'qqmusic'])
      removeElements(container, [
        'mpvoice', 'mpcps', 'mp-miniprogram', 'mp-common-product',
      ])
    } else {
      removeElements(container, [
        'mpprofile', 'qqmusic', 'mpvoice', 'mpcps',
        'mp-miniprogram', 'mp-common-product',
      ])
    }
  }

  if (config.removeSvgImages) {
    processSvgImages(container)
  }

  removeElements(container, config.keepStyles ? ['script', 'noscript'] : ['script', 'style', 'noscript'])

  cleanSourcePlatformLinks(container)

  if (config.removeLinks) {
    processLinks(container, config.keepLinkDomains)
  }

  if (config.processLazyImages) {
    processLazyImages(container)
  }

  if (config.removeEmptyElements) {
    removeEmptyElements(container)
  }

  if (config.removeEmptyImages) {
    removeEmptyImages(container)
  }

  if (config.removeDataAttributes) {
    removeDataAttributes(container)
  }

  if (config.removeSrcset || config.removeSizes) {
    removeImageAttributes(container, config)
  }

  if (config.normalizeViaMarkdown) {
    const md = htmlToMarkdownNative(container.innerHTML)
    container.innerHTML = markdownToHtml(md)
  }

  if (config.convertSectionToDiv) {
    convertSections(container, 'div')
  } else if (config.convertSectionToP) {
    convertSections(container, 'p')
  }

  if (config.removeTrailingBr) {
    removeTrailingBr(container)
  }

  if (config.unwrapNestedFigures) {
    unwrapNestedFigures(container)
  }

  if (config.flattenNestedBold) {
    flattenNestedBold(container)
  }

  if (config.unwrapSingleChildSpans) {
    unwrapSingleChildSpans(container)
  }

  if (config.unwrapSingleChildContainers) {
    unwrapSingleChildContainers(container)
  }

  if (config.compactHtml) {
    compactHtml(container)
  }

  if (config.convertTablesToText) {
    convertTablesToText(container)
  }

  if (config.removeEmptyLines) {
    removeEmptyLines(container)
  }

  if (config.removeEmptyDivs) {
    removeEmptyDivs(container)
  }

  if (config.removeNestedEmptyContainers) {
    removeNestedEmptyContainers(container)
  }

  const html = container.innerHTML

  const markdown = htmlToMarkdownNative(html)
  return { html, markdown }
}

export function preprocessForMultiplePlatforms(
  rawHtml: string,
  configs: Record<string, PreprocessConfig>
): Record<string, PreprocessResult> {
  const results: Record<string, PreprocessResult> = {}

  for (const [platformId, config] of Object.entries(configs)) {
    results[platformId] = preprocessForPlatform(rawHtml, config)
  }

  return results
}

function removeComments(container: HTMLElement): void {
  const iterator = document.createNodeIterator(
    container,
    NodeFilter.SHOW_COMMENT,
    null
  )
  const comments: Comment[] = []
  let node: Comment | null
  while ((node = iterator.nextNode() as Comment | null)) {
    comments.push(node)
  }
  comments.forEach((comment) => comment.remove())
}

function removeElements(container: HTMLElement, selectors: string[]): void {
  const selector = selectors.join(', ')
  container.querySelectorAll(selector).forEach((el) => el.remove())
}

function removeElementsWithParent(container: HTMLElement, selectors: string[]): void {
  const selector = selectors.join(', ')
  container.querySelectorAll(selector).forEach((el) => {
    const parent = el.parentElement
    if (parent && parent !== container) {
      parent.remove()
    } else {
      el.remove()
    }
  })
}

function processSvgImages(container: HTMLElement): void {
  const svgImages = container.querySelectorAll('img[src^="data:image/svg"]')
  svgImages.forEach((img) => {
    const dataSrc = img.getAttribute('data-src')
    if (dataSrc) {
      img.setAttribute('src', dataSrc)
    } else {
      img.remove()
    }
  })
}

function cleanSourcePlatformLinks(container: HTMLElement): void {
  const links = Array.from(container.querySelectorAll('a'))
  for (const link of links) {
    const href = link.getAttribute('href') || ''
    if (SOURCE_LINK_REMOVE_DOMAINS.some(d => href.includes(d))) {
      const parent = link.parentNode
      if (!parent) continue
      while (link.firstChild) {
        parent.insertBefore(link.firstChild, link)
      }
      parent.removeChild(link)
      continue
    }
    const rule = SOURCE_LINK_REDIRECT_RULES.find(r => href.includes(r.domain))
    if (rule) {
      try {
        const url = new URL(href)
        const real = url.searchParams.get(rule.param)
        if (real) link.setAttribute('href', real)
      } catch {}
    }
  }
}

function processLinks(container: HTMLElement, keepDomains?: string[]): void {
  const links = container.querySelectorAll('a')

  links.forEach((link) => {
    const href = link.getAttribute('href')

    if (href && keepDomains?.length) {
      const shouldKeep = keepDomains.some(domain => href.includes(domain))
      if (shouldKeep) return
    }

    const span = document.createElement('span')
    span.innerHTML = link.innerHTML
    link.parentNode?.replaceChild(span, link)
  })
}

function processLazyImages(container: HTMLElement): void {
  const imgs = container.querySelectorAll('img')
  const lazySrcAttrs = ['data-src', 'data-original', 'data-actualsrc', '_src']

  imgs.forEach((img) => {
    for (const attr of lazySrcAttrs) {
      const lazySrc = img.getAttribute(attr)
      if (lazySrc && !lazySrc.startsWith('data:image/svg')) {
        if (!img.src || img.src.startsWith('data:image/svg')) {
          img.src = lazySrc
        }
        break
      }
    }
    lazySrcAttrs.forEach(attr => img.removeAttribute(attr))
  })
}

function isLineNumberContainer(el: Element, codeLineCount: number): boolean {
  if (codeLineCount < 2 || el.matches('pre, code') || el.querySelector('pre, code')) return false
  if (el.matches('ul, ol')) {
    const items = Array.from(el.children)
    if (items.length !== codeLineCount || !items.every(item => item.tagName === 'LI')) return false
    const labels = items.map(item => item.textContent?.trim() || '')
    return labels.every(label => !label) || labels.every((label, i) => label === String(i + 1))
  }
  const lines = (el.textContent || '').trim().split(/[\r\n]+/)
  return lines.length === codeLineCount && lines.every((line, i) => line.trim() === String(i + 1))
}
function removeLineNumberSiblings(pre: Element, text: string): void {
  const lineCount = text.split('\n').length
  for (const sibling of [pre.previousElementSibling, pre.nextElementSibling]) {
    if (sibling && isLineNumberContainer(sibling, lineCount)) sibling.remove()
  }
}

const LINE_CONTAINER_TAGS = new Set(['CODE', 'DIV', 'P', 'LI'])

function isValidLineStructure(children: Element[]): boolean {
  if (children.length < 2) return false

  const firstTag = children[0].tagName

  if (firstTag === 'BR') return false

  if (LINE_CONTAINER_TAGS.has(firstTag)) {
    const allSameTag = children.every(child => child.tagName === firstTag)
    if (!allSameTag) return false

    const parent = children[0].parentElement
    if (parent) {
      for (const node of Array.from(parent.childNodes)) {
        if (node.nodeType === 3 && node.textContent?.trim()) {
          return false
        }
      }
    }

    return true
  }

  const allBlock = children.every(child => {
    const style = child.getAttribute('style') || ''
    return style.includes('display:block') || style.includes('display: block')
  })

  return allBlock
}

function findLinesContainer(el: Element, depth: number): Element | null {
  if (depth > 4) return null

  const children = Array.from(el.children)

  if (isValidLineStructure(children)) {
    return el
  }

  if (children.length === 1) {
    return findLinesContainer(children[0], depth + 1)
  }

  return null
}

function findCodeLinesContainer(pre: Element): Element | null {
  return findLinesContainer(pre, 0)
}

function processCodeBlocks(container: HTMLElement, source?: Element): void {
  const sourceBlocks = source?.querySelectorAll('pre')
  const pres = container.querySelectorAll('pre')
  const embeddedGutter = '.gutter, .line-numbers-rows, .hljs-ln-numbers, .code-snippet__line-index, [class*="line-number"], [class*="lineNumber"]'
  removeElements(container, [
    'ul.code-snippet__line-index',
    '.code-snippet__line-index',
    '.line-numbers-rows',
    '.hljs-ln-numbers',
    '.gutter',
  ])

  pres.forEach((pre, index) => {
    try {
      const original = sourceBlocks?.[index]
      const lang = detectCodeLang(pre)
      pre.querySelectorAll(embeddedGutter).forEach(gutter => gutter.remove())
      findInnerLineNumberColumns(pre).forEach(el => el.remove())
      const linesContainer = findCodeLinesContainer(pre)
      const hasBreaks = !!pre.querySelector('br')
      pre.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
      let text = pre.textContent || ''
      if (linesContainer) {
        text = Array.from(linesContainer.children, line => line.textContent || '').join('\n')
      } else if (!hasBreaks && !/[\r\n]/.test(text) && original?.isConnected && !original.querySelector(embeddedGutter)) {
        text = (original.querySelector('code') || original).innerText || text
      }
      text = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '')
      removeLineNumberSiblings(pre, text)
      if (!text.trim()) {
        pre.remove()
        return
      }
      const code = pre.ownerDocument.createElement('code')
      code.textContent = text
      pre.replaceChildren(code)
      pre.removeAttribute('class')
      pre.removeAttribute('style')
      pre.removeAttribute('data-lang')

      if (lang) {
        pre.setAttribute('data-lang', lang)
        pre.className = `language-${lang}`
      }
    } catch (e) {
      logger.error('processCodeBlocks error:', e)
    }
  })
}

export function preprocessCodeBlocks(container: HTMLElement): void {
  processCodeBlocks(container)
}

function removeEmptyImages(container: HTMLElement): void {
  container.querySelectorAll('img').forEach((img) => {
    if (!img.src || img.src === window.location.href) {
      img.remove()
    }
  })
}

function removeEmptyElements(container: HTMLElement): void {
  for (let i = 0; i < 3; i++) {
    const emptyElements = container.querySelectorAll('p, div, section, span, figure')
    let removed = 0

    emptyElements.forEach((el) => {
      const hasText = el.textContent?.trim()
      const hasMedia = el.querySelector('img, video, audio, iframe, canvas, svg')

      if (!hasText && !hasMedia) {
        el.remove()
        removed++
      }
    })

    if (removed === 0) break
  }
}

function removeDataAttributes(container: HTMLElement): void {
  const allElements = container.querySelectorAll('*')

  allElements.forEach((el) => {
    const attrs = Array.from(el.attributes)
    attrs.forEach((attr) => {
      if (attr.name.startsWith('data-') && !['data-src', 'data-callout', 'data-callout-fold'].includes(attr.name)) {
        el.removeAttribute(attr.name)
      }
    })
  })
}

function removeImageAttributes(container: HTMLElement, config: PreprocessConfig): void {
  const images = container.querySelectorAll('img')
  images.forEach((img) => {
    if (config.removeSrcset) img.removeAttribute('srcset')
    if (config.removeSizes) img.removeAttribute('sizes')
    img.removeAttribute('loading')
    img.removeAttribute('decoding')
  })
}

function convertSections(container: HTMLElement, targetTag: 'div' | 'p'): void {
  const sections = container.querySelectorAll('section')
  sections.forEach((section) => {
    const newEl = document.createElement(targetTag)
    newEl.innerHTML = section.innerHTML
    Array.from(section.attributes).forEach((attr) => {
      newEl.setAttribute(attr.name, attr.value)
    })
    section.parentNode?.replaceChild(newEl, section)
  })
}

function removeTrailingBr(container: HTMLElement): void {
  const elements = container.querySelectorAll('p, div, section')
  elements.forEach((el) => {
    while (el.lastElementChild?.tagName === 'BR') {
      el.lastElementChild.remove()
    }
  })
}

function flattenNestedBold(container: HTMLElement): void {
  const selectors = ['b b', 'b strong', 'strong b', 'strong strong']
  for (let i = 0; i < 5; i++) {
    let removed = 0
    for (const sel of selectors) {
      container.querySelectorAll(sel).forEach((inner) => {
        const parent = inner.parentNode
        if (!parent) return
        while (inner.firstChild) {
          parent.insertBefore(inner.firstChild, inner)
        }
        parent.removeChild(inner)
        removed++
      })
    }
    if (removed === 0) break
  }
}

function unwrapSingleChildSpans(container: HTMLElement): void {
  for (let i = 0; i < 10; i++) {
    let unwrapped = 0

    const allSpans = Array.from(container.querySelectorAll('span'))

    for (const span of allSpans) {
      if (!span.parentNode) continue

      if (span.childNodes.length === 0) continue

      const hasDirectText = Array.from(span.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()
      )
      if (hasDirectText) continue

      const parent = span.parentNode
      while (span.firstChild) {
        parent.insertBefore(span.firstChild, span)
      }
      parent.removeChild(span)
      unwrapped++
    }

    if (unwrapped === 0) break
  }
}

function unwrapNestedFigures(container: HTMLElement): void {
  for (let i = 0; i < 5; i++) {
    const nestedFigures = container.querySelectorAll('figure > figure')
    if (nestedFigures.length === 0) break

    nestedFigures.forEach((innerFigure) => {
      const outerFigure = innerFigure.parentElement
      if (outerFigure?.tagName === 'FIGURE') {
        outerFigure.parentNode?.replaceChild(innerFigure, outerFigure)
      }
    })
  }
}

function unwrapSingleChildContainers(container: HTMLElement): void {
  for (let i = 0; i < 5; i++) {
    let unwrapped = 0

    const divs = container.querySelectorAll('div')
    divs.forEach((div) => {
      const children = Array.from(div.childNodes).filter(
        (node) => node.nodeType === Node.ELEMENT_NODE ||
          (node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
      )

      if (children.length === 1 && children[0].nodeType === Node.ELEMENT_NODE) {
        const child = children[0] as HTMLElement
        if (['DIV', 'ARTICLE', 'P', 'SECTION'].includes(child.tagName)) {
          div.parentNode?.replaceChild(child, div)
          unwrapped++
        }
      }
    })

    if (unwrapped === 0) break
  }
}

function compactHtml(container: HTMLElement): void {
  const walker = document.createTreeWalker(
    container,
    NodeFilter.SHOW_TEXT,
    null
  )

  const nodesToRemove: Text[] = []
  let node: Text | null

  while ((node = walker.nextNode() as Text | null)) {
    if (node.textContent && /^\s+$/.test(node.textContent)) {
      const prev = node.previousSibling
      const next = node.nextSibling
      const parent = node.parentNode

      if (parent && !(parent as Element).closest?.('pre, code')) {
        if ((!prev || prev.nodeType === Node.ELEMENT_NODE) &&
            (!next || next.nodeType === Node.ELEMENT_NODE)) {
          nodesToRemove.push(node)
        }
      }
    }
  }

  nodesToRemove.forEach((n) => n.remove())
}

function removeEmptyLines(container: HTMLElement): void {
  const elements = container.querySelectorAll('p, section')
  elements.forEach((el) => {
    const hasOnlyBrOrWhitespace = Array.from(el.childNodes).every((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return !node.textContent?.trim()
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        return (node as Element).tagName === 'BR'
      }
      return true
    })

    if (hasOnlyBrOrWhitespace) {
      el.remove()
    }
  })
}

function removeEmptyDivs(container: HTMLElement): void {
  const divs = container.querySelectorAll('div')
  divs.forEach((div) => {
    if (div.querySelector('img, video, audio, canvas, svg, iframe')) {
      return
    }

    const hasOnlyBrOrWhitespace = Array.from(div.childNodes).every((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return !node.textContent?.trim()
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        return (node as Element).tagName === 'BR'
      }
      return true
    })

    if (hasOnlyBrOrWhitespace) {
      div.remove()
    }
  })
}

function removeNestedEmptyContainers(container: HTMLElement): void {
  for (let i = 0; i < 5; i++) {
    let removed = 0

    const elements = container.querySelectorAll('div, section, article, span')
    elements.forEach((el) => {
      if (el.querySelector('img, video, audio, canvas, svg, iframe')) {
        return
      }

      const text = el.textContent?.trim() || ''
      const hasChildren = el.children.length > 0

      if (!text && !hasChildren) {
        el.remove()
        removed++
        return
      }

      if (!text && hasChildren) {
        const allBr = Array.from(el.children).every(
          (child) => child.tagName === 'BR'
        )
        if (allBr) {
          el.remove()
          removed++
        }
      }
    })

    if (removed === 0) break
  }
}

function convertTablesToText(container: HTMLElement): void {
  const tables = container.querySelectorAll('table')

  tables.forEach((table) => {
    const headers: string[] = []
    const theadRow = table.querySelector('thead tr')
    if (theadRow) {
      theadRow.querySelectorAll('th, td').forEach((cell) => {
        headers.push(cell.textContent?.trim() || '')
      })
    }

    const rows: string[][] = []
    const bodyRows = table.querySelectorAll('tbody tr, tr')
    bodyRows.forEach((row) => {
      if (row.parentElement?.tagName === 'THEAD') return
      const cells = row.querySelectorAll('td, th')
      if (headers.length === 0 && row === bodyRows[0]) {
        const allTh = Array.from(cells).every((c) => c.tagName === 'TH')
        if (allTh) {
          cells.forEach((cell) => headers.push(cell.textContent?.trim() || ''))
          return
        }
      }

      const rowData: string[] = []
      cells.forEach((cell) => {
        rowData.push(cell.textContent?.trim() || '')
      })
      if (rowData.length > 0) {
        rows.push(rowData)
      }
    })

    const fragment = document.createDocumentFragment()

    if (headers.length > 0) {
      rows.forEach((row) => {
        const parts = row.map((val, i) => {
          const header = headers[i] || ''
          return header ? `${header}: ${val}` : val
        })
        const p = document.createElement('p')
        p.textContent = parts.join(' | ')
        fragment.appendChild(p)
      })
    } else {
      rows.forEach((row) => {
        const p = document.createElement('p')
        p.textContent = row.join(' | ')
        fragment.appendChild(p)
      })
    }

    table.replaceWith(fragment)
  })
}


/**
 * @deprecated 使用 preprocessForPlatform 代替
 *
 * 注意：此函数是全局预处理，不使用平台特定配置。
 * 如需使用平台配置（如知乎的 removeEmptyLines），应使用 preprocessForPlatform。
 */
export function preprocessContentDOM(container: HTMLElement): void {
  removeComments(container)
  removeElements(container, ['iframe', 'script', 'style', 'noscript'])
  removeElements(container, ['mpprofile', 'qqmusic', 'mpvoice', 'mpcps', 'mp-miniprogram', 'mp-common-product'])
  processSvgImages(container)
  processLazyImages(container)
  processCodeBlocks(container)
  removeEmptyElements(container)
  removeDataAttributes(container)
  removeImageAttributes(container, { outputFormat: 'html', removeSrcset: true, removeSizes: true })
}

/**
 * @deprecated 使用 preprocessForPlatform 代替
 */
export function preprocessContentString(html: string): string {
  const tempDiv = document.createElement('div')
  tempDiv.innerHTML = html
  preprocessContentDOM(tempDiv)
  return tempDiv.innerHTML
}

export function cloneArticleContent(root: Element): HTMLElement {
  const clone = root.cloneNode(true) as HTMLElement
  processCodeBlocks(clone, root)
  return clone
}
