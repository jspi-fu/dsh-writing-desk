/**
 * Turndown HTML→Markdown 转换工具
 *
 * 基于 turndown 库，添加表格和代码块扩展规则
 * 移植自旧版 @wechatsync/drivers/tools/turnDownExtend.js
 *
 */

import TurndownService from 'turndown'
import { parseHTML } from 'linkedom/worker'

export const SOURCE_LINK_REMOVE_DOMAINS = [
  'zhida.zhihu.com',
]

export const SOURCE_LINK_REDIRECT_RULES: Array<{ domain: string; param: string }> = [
  { domain: 'link.zhihu.com', param: 'target' },
]

function decodeHtmlEntities(text: string): string {
  let result = text

  for (let i = 0; i < 3; i++) {
    const prev = result
    result = result.replace(/&amp;/g, '&')
    if (prev === result) break
  }

  result = result.replace(/&#[xX]([0-9a-fA-F]+);/g, (_, hex) => {
    return String.fromCharCode(parseInt(hex, 16))
  })

  result = result.replace(/&#(\d+);/g, (_, dec) => {
    return String.fromCharCode(parseInt(dec, 10))
  })

  const namedEntities: Record<string, string> = {
    '&lt;': '<',
    '&gt;': '>',
    '&amp;': '&',
    '&quot;': '"',
    '&apos;': "'",
    '&#039;': "'",
    '&nbsp;': ' ',
    '&ndash;': '\u2013',
    '&mdash;': '\u2014',
    '&lsquo;': '\u2018',
    '&rsquo;': '\u2019',
    '&ldquo;': '\u201C',
    '&rdquo;': '\u201D',
    '&copy;': '\u00A9',
    '&reg;': '\u00AE',
    '&trade;': '\u2122',
    '&hellip;': '\u2026',
  }

  for (const [entity, char] of Object.entries(namedEntities)) {
    result = result.split(entity).join(char)
  }

  return result
}

const KNOWN_HTML_TAGS = [
  'span', 'em', 'strong', 'b', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark',
  'sub', 'sup', 'small', 'big', 'font', 'a',
  'code', 'pre', 'kbd', 'samp', 'var', 'tt',
  'div', 'p', 'section', 'article', 'header', 'footer', 'aside', 'nav',
  'main', 'figure', 'figcaption', 'blockquote', 'address',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'br', 'hr', 'wbr',
  'abbr', 'acronym', 'cite', 'dfn', 'q', 'time', 'ruby', 'rt', 'rp',
  'bdi', 'bdo', 'data', 'meter', 'progress', 'output', 'details', 'summary',
  'mpvoice', 'mpprofile', 'qqmusic', 'mpcps',
]

function extractCodeText(html: string): string {
  const LT_PLACEHOLDER = '\x00__CODE_LT__\x00'
  const GT_PLACEHOLDER = '\x00__CODE_GT__\x00'

  let text = html

  text = text.replace(/&lt;/gi, LT_PLACEHOLDER)
  text = text.replace(/&gt;/gi, GT_PLACEHOLDER)
  text = text.replace(/&#0*60;/gi, LT_PLACEHOLDER)
  text = text.replace(/&#0*62;/gi, GT_PLACEHOLDER)
  text = text.replace(/&#x0*3[cC];/gi, LT_PLACEHOLDER)
  text = text.replace(/&#x0*3[eE];/gi, GT_PLACEHOLDER)

  const tagPattern = KNOWN_HTML_TAGS.join('|')
  text = text.replace(new RegExp(`<(${tagPattern})\\b[^>]*\\/?>`, 'gi'), '')
  text = text.replace(new RegExp(`<\\/(${tagPattern})>`, 'gi'), '')

  text = text.replace(new RegExp(LT_PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<')
  text = text.replace(new RegExp(GT_PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '>')

  text = decodeHtmlEntities(text)

  return text
}

export function fixUnescapedLtInCode(html: string): string {
  let result = html.replace(/<pre([^>]*)>([\s\S]*?)<\/pre>/gi, (_match, attrs, content) => {
    const fixedContent = escapeNonTagLt(content)
    return `<pre${attrs}>${fixedContent}</pre>`
  })

  result = result.replace(/<code([^>]*)>([\s\S]*?)<\/code>/gi, (_match, attrs, content) => {
    const fixedContent = escapeNonTagLt(content)
    return `<code${attrs}>${fixedContent}</code>`
  })

  return result
}

function escapeNonTagLt(content: string): string {
  return content.replace(/<(?![a-zA-Z\/!])/g, '&lt;')
}

export function extractCodeFromHtml(html: string): string {
  let text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/?code[^>]*>/gi, '')

  text = extractCodeText(text)

  return text.trim()
}

export interface TurndownOptions {
  headingStyle?: 'setext' | 'atx'
  hr?: string
  bulletListMarker?: '-' | '+' | '*'
  codeBlockStyle?: 'indented' | 'fenced'
  fence?: '```' | '~~~'
  emDelimiter?: '_' | '*'
  strongDelimiter?: '__' | '**'
  linkStyle?: 'inlined' | 'referenced'
  linkReferenceStyle?: 'full' | 'collapsed' | 'shortcut'
}

function normalizeCellContent(content: string): string {
  let result = content.replace(/^\s+|\s+$/g, '')
  result = result.replace(/\|/g, '\\|')
  result = result.replace(/\s*\r?\n\s*/g, '<br>')
  result = result.replace(/[ \t]{2,}/g, ' ')
  return result
}

function cell(content: string, node: Element): string {
  const normalized = normalizeCellContent(content)
  const parent = node.parentNode as Element | null
  if (!parent) {
    return '| ' + normalized + ' |'
  }
  const siblings = parent.querySelectorAll('th, td')
  const index = Array.from(siblings).indexOf(node)
  const prefix = index === 0 ? '| ' : ' '
  return prefix + normalized + ' |'
}

function getLeadingCheckbox(li: Element): Element | null {
  const first = li.firstElementChild
  if (first?.matches('input[type="checkbox"]')) return first
  if (first?.tagName === 'P') {
    const nested = first.firstElementChild
    if (nested?.matches('input[type="checkbox"]')) return nested
  }
  return null
}

function addTaskListRule(turndownService: TurndownService): void {
  turndownService.addRule('taskListItem', {
    filter: node => node.nodeName === 'LI' && getLeadingCheckbox(node as Element) !== null,
    replacement: function(content, node, options) {
      const checkbox = getLeadingCheckbox(node as Element)
      const marker = checkbox?.hasAttribute('checked') ? '[x] ' : '[ ] '
      content = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n    ')
      let prefix = options.bulletListMarker + ' '
      const parent = node.parentNode as Element | null
      if (parent?.nodeName === 'OL') {
        const start = parent.getAttribute('start')
        const index = Array.prototype.indexOf.call(parent.children, node)
        prefix = (start ? Number(start) + index : index + 1) + '. '
      }
      return prefix + marker + content.trim() + (node.nextSibling && !/\n$/.test(content) ? '\n' : '')
    }
  })
}

function addInlineSyntaxRules(turndownService: TurndownService): void {
  turndownService.addRule('highlight', {
    filter: 'mark',
    replacement: (content) => '==' + content + '=='
  })

  turndownService.addRule('strikethrough', {
    filter: node => ['DEL', 'S', 'STRIKE'].includes(node.nodeName),
    replacement: (content) => '~~' + content + '~~'
  })

  turndownService.addRule('superscript', {
    filter: node => node.nodeName === 'SUP' && !(node as Element).getAttribute('id')?.startsWith('fnref:'),
    replacement: (content) => '<sup>' + content + '</sup>'
  })

  turndownService.addRule('subscript', {
    filter: 'sub',
    replacement: (content) => '<sub>' + content + '</sub>'
  })
}

function addFootnoteRules(turndownService: TurndownService): void {
  turndownService.addRule('footnoteReference', {
    filter: node => node.nodeName === 'SUP' && !!(node as Element).getAttribute('id')?.startsWith('fnref:'),
    replacement: (_content, node) => '[^' + ((node as Element).getAttribute('id') || '').replace('fnref:', '') + ']'
  })

  turndownService.addRule('footnotesList', {
    filter: node => node.nodeName === 'OL' && (node as Element).getAttribute('id') === 'footnotes',
    replacement: (_content, node) => {
      const references = Array.from((node as Element).children).map(li => {
        const rawId = li.getAttribute('id') || ''
        const id = rawId.startsWith('fn:')
          ? rawId.slice(3)
          : (rawId.split('/').pop()?.match(/cite_note-(.+)/)?.[1] || rawId)
        const clone = li.cloneNode(true) as Element
        clone.querySelectorAll('sup, a[href*="#fnref"], .footnote-backref').forEach(el => el.remove())
        return '[^' + id + ']: ' + turndownService.turndown(clone.innerHTML).trim()
      })
      return '\n\n' + references.join('\n\n') + '\n\n'
    }
  })
}

function addCalloutRule(turndownService: TurndownService): void {
  turndownService.addRule('callout', {
    filter: node => node.nodeName === 'DIV'
      && (node as Element).classList.contains('callout')
      && !!(node as Element).getAttribute('data-callout'),
    replacement: (_content, node) => {
      const element = node as Element
      const rawType = element.getAttribute('data-callout') || 'note'
      const type = /^[a-z0-9_-]+$/i.test(rawType) ? rawType : 'note'
      const fold = element.getAttribute('data-callout-fold')
      const foldIndicator = fold === '-' || fold === '+' ? fold : ''
      const title = element.querySelector('.callout-title-inner')?.textContent?.trim()
        || type.charAt(0).toUpperCase() + type.slice(1)
      const contentElement = element.querySelector('.callout-content')
      const body = turndownService.turndown((contentElement || element).innerHTML).trim()
      const quoted = body.split('\n').map(line => '> ' + line).join('\n')
      return '\n\n> [!' + type + ']' + foldIndicator + ' ' + title + '\n' + quoted + '\n\n'
    }
  })
}

function addDetailsRule(turndownService: TurndownService): void {
  turndownService.addRule('details', {
    filter: 'details',
    replacement: (_content, node) => {
      const element = node as Element
      const summary = element.querySelector('summary')?.textContent?.trim() || ''
      const clone = element.cloneNode(true) as Element
      clone.querySelector('summary')?.remove()
      const body = turndownService.turndown(clone.innerHTML).trim()
      return '\n\n<details>\n<summary>' + summary + '</summary>\n\n' + body + '\n\n</details>\n\n'
    }
  })
}

function addMathRule(turndownService: TurndownService): void {
  turndownService.addRule('math', {
    filter: node => node.nodeName === 'MATH',
    replacement: (_content, node) => {
      const element = node as Element
      const latex = element.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim()
        || element.getAttribute('alttext')?.trim()
        || element.textContent?.trim()
        || ''
      const display = element.getAttribute('display') === 'block'
        || element.classList.contains('katex-display')
        || element.classList.contains('mwe-math-fallback-image-display')
      return display ? '\n\n$$\n' + latex + '\n$$\n\n' : '$' + latex + '$'
    }
  })
}

function addHeadingRule(turndownService: TurndownService): void {
  turndownService.addRule('heading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (_content, node, options) => {
      const element = node as Element
      const level = Number(element.nodeName.charAt(1))
      const clone = element.cloneNode(true) as Element
      clone.querySelectorAll('a[aria-hidden="true"]').forEach(el => el.remove())
      clone.querySelectorAll('a.anchor, a.heading-anchor, a.permalink, a.anchor-link').forEach(el => {
        const label = el.textContent?.trim() || ''
        if (/^[#¶🔗]*$/.test(label)) {
          el.remove()
        } else {
          el.replaceWith(...Array.from(el.childNodes))
        }
      })
      const text = turndownService.turndown(clone.innerHTML).trim()
      if (options.headingStyle === 'setext' && level < 3) {
        return '\n\n' + text + '\n' + (level === 1 ? '=' : '-').repeat(text.length) + '\n\n'
      }
      return '\n\n' + '#'.repeat(level) + ' ' + text + '\n\n'
    }
  })
}

function addExtensionRules(turndownService: TurndownService): void {
  addHeadingRule(turndownService)

  turndownService.addRule('figure', {
    filter: 'figure',
    replacement: function(content) {
      return content
    }
  })

  turndownService.addRule('figcaption', {
    filter: 'figcaption',
    replacement: function(content) {
      return content ? '\n*' + content.trim() + '*\n' : ''
    }
  })

  turndownService.addRule('mathScript', {
    filter: node => node.nodeName === 'SCRIPT' && /^math\/tex(?:;|$)/i.test(node.getAttribute('type') || ''),
    replacement: (_content, node) => {
      const formula = node.textContent || ''
      return (node as Element).getAttribute('type')?.includes('display')
        ? '\n\n$$\n' + formula + '\n$$\n\n'
        : '$' + formula + '$'
    },
  })
  turndownService.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: function(content, node) {
      return cell(content, node as Element)
    }
  })

  turndownService.addRule('tableRow', {
    filter: 'tr',
    replacement: function(content, node) {
      const tr = node as Element
      let borderCells = ''
      const alignMap: Record<string, string> = { left: ':---', right: '---:', center: ':---:' }

      if (tr.closest('table')?.querySelector('tr') === tr) {
        const cells = tr.querySelectorAll('th, td')
        cells.forEach((child) => {
          let border = '---'
          const align = (child.getAttribute('align') || (child as HTMLElement).style?.textAlign || '').toLowerCase()

          if (align && alignMap[align]) {
            border = alignMap[align]
          }

          borderCells += cell(border, child)
        })
      }
      return '\n' + content + (borderCells ? '\n' + borderCells : '')
    }
  })

  turndownService.addRule('table', {
    filter: 'table',
    replacement: function(content, node) {
      const table = node as Element
      if (table.querySelector('[colspan], [rowspan]')) {
        return '\n\n' + table.outerHTML + '\n\n'
      }
      content = content.replace(/\n\n/g, '\n')
      return '\n\n' + content + '\n\n'
    }
  })

  turndownService.addRule('tableSection', {
    filter: ['thead', 'tbody', 'tfoot'],
    replacement: function(content) {
      return content
    }
  })

  turndownService.addRule('preCode', {
    filter: ['pre'],
    replacement: function(_content, node, options) {
      const pre = node as HTMLPreElement

      const code = pre.querySelector('code')
      let language = pre.getAttribute('data-lang') || pre.getAttribute('data-language')
        || code?.getAttribute('data-lang') || code?.getAttribute('data-language')
        || extractLangFromClass(code?.className || '') || extractLangFromClass(pre.className) || 'bash'
      pre.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
      const codeElements = pre.querySelectorAll('code')
      let text: string
      if (codeElements.length > 1) {
        const lines: string[] = []
        codeElements.forEach((codeEl) => {
          lines.push(codeEl.textContent || '')
        })
        text = lines.join('\n')
      } else {
        text = pre.textContent || ''
      }

      text = text
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/^\n+/, '')
        .replace(/\n+$/, '')

      if (!text.trim()) {
        return ''
      }

      language = language.replace(/[^a-zA-Z0-9+#._-]/g, '').toLowerCase()

      if (options.codeBlockStyle === 'indented') {
        return '\n\n' + text.replace(/^/gm, '    ') + '\n\n'
      }
      const marker = options.fence === '~~~' ? '~' : '`'
      let fenceLength = 3
      for (const run of text.matchAll(marker === '~' ? /~+/g : /`+/g)) {
        fenceLength = Math.max(fenceLength, run[0].length + 1)
      }
      const fence = marker.repeat(fenceLength)

      return '\n\n' + fence + language + '\n' + text + '\n' + fence + '\n\n'
    }
  })

  turndownService.addRule('sourcePlatformLinks', {
    filter: function(node) {
      if (node.nodeName !== 'A') return false
      const href = (node as Element).getAttribute('href') || ''
      return SOURCE_LINK_REMOVE_DOMAINS.some(d => href.includes(d))
        || SOURCE_LINK_REDIRECT_RULES.some(r => href.includes(r.domain))
    },
    replacement: function(content, node) {
      const href = (node as Element).getAttribute('href') || ''
      if (SOURCE_LINK_REMOVE_DOMAINS.some(d => href.includes(d))) {
        return content
      }
      const rule = SOURCE_LINK_REDIRECT_RULES.find(r => href.includes(r.domain))
      if (rule) {
        try {
          const url = new URL(href)
          const real = url.searchParams.get(rule.param)
          if (real) return '[' + content + '](' + real + ')'
        } catch {}
      }
      return '[' + content + '](' + href + ')'
    }
  })

  addTaskListRule(turndownService)
  addInlineSyntaxRules(turndownService)
  addFootnoteRules(turndownService)
  addCalloutRule(turndownService)
  addDetailsRule(turndownService)
  addMathRule(turndownService)
}

function preserveLatexFormulas(turndownService: TurndownService): void {
  const escapeText = turndownService.escape.bind(turndownService)
  const formulaPattern = /\$\$[\s\S]+?\$\$|\$(?![\s$])(?:\\.|[^$\\\r\n])*?(?<!\s)\$(?!\d)/g

  turndownService.escape = (text: string): string => {
    let result = ''
    let cursor = 0

    for (const match of text.matchAll(formulaPattern)) {
      const start = match.index
      if (start > 0 && text[start - 1] === '\\') continue
      result += escapeText(text.slice(cursor, start)) + match[0]
      cursor = start + match[0].length
    }

    return result + escapeText(text.slice(cursor))
  }
}

export function createTurndownService(options: TurndownOptions = {}): TurndownService {
  const turndownService = new TurndownService({
    headingStyle: options.headingStyle || 'atx',
    hr: options.hr || '---',
    bulletListMarker: options.bulletListMarker || '-',
    codeBlockStyle: options.codeBlockStyle || 'fenced',
    fence: options.fence || '```',
    emDelimiter: options.emDelimiter || '*',
    strongDelimiter: options.strongDelimiter || '**',
    linkStyle: options.linkStyle || 'inlined',
    linkReferenceStyle: options.linkReferenceStyle || 'full',
  })

  addExtensionRules(turndownService)
  preserveLatexFormulas(turndownService)

  return turndownService
}

export function htmlToMarkdown(html: string, options: TurndownOptions = {}): string {
  const doc = typeof document === 'undefined' ? parseHTML('<html></html>').document : document
  const container = doc.createElement('div')
  container.innerHTML = html
  container.querySelectorAll('ul[class*="code-snippet__line-index"]').forEach(el => el.remove())
  return createTurndownService(options).turndown(container)
}

function extractLangFromClass(className: string): string {
  if (!className) return ''

  const patterns = [
    /language-(\w+)/i,
    /lang-(\w+)/i,
    /\bhljs\s+(\w+)/i,
    /\b(javascript|typescript|python|java|cpp|c|csharp|go|rust|ruby|php|swift|kotlin|scala|sql|html|css|json|xml|yaml|markdown|bash|shell|powershell)\b/i,
  ]

  for (const pattern of patterns) {
    const match = className.match(pattern)
    if (match) {
      return match[1].toLowerCase()
    }
  }

  return ''
}

let defaultService: TurndownService | null = null

export function getDefaultTurndownService(): TurndownService {
  if (!defaultService) {
    defaultService = createTurndownService()
  }
  return defaultService
}

export { TurndownService }

export function htmlToMarkdownNative(html: string, options: TurndownOptions = {}): string {
  return htmlToMarkdown(html, options)
}

import { marked } from 'marked'

export function markdownToHtml(markdown: string): string {
  return marked.parse(markdown, { async: false }) as string
}

export function normalizeHtml(html: string, options: TurndownOptions = {}): string {
  const markdown = htmlToMarkdown(html, options)
  return markdownToHtml(markdown)
}
