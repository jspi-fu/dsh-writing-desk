/**
 * Turndown HTML→Markdown 转换工具
 *
 * 基于 turndown 库，添加表格和代码块扩展规则
 * 移植自旧版 @wechatsync/drivers/tools/turnDownExtend.js
 *
 */

import TurndownService from 'turndown'
import { parseHTML } from 'linkedom/worker'

// ============ 源平台链接清理规则 ============

/** 需要去除的站内链接域名（去掉 <a> 只保留文本） */
export const SOURCE_LINK_REMOVE_DOMAINS = [
  'zhida.zhihu.com',
]

/** 跳转中转规则：domain → 真实 URL 所在的 query 参数名 */
export const SOURCE_LINK_REDIRECT_RULES: Array<{ domain: string; param: string }> = [
  { domain: 'link.zhihu.com', param: 'target' },
]

// ============ HTML 实体解码工具 ============

/**
 * 完整的 HTML 实体解码（用于代码块提取）
 * 处理：命名实体、十进制实体、十六进制实体、双重编码
 */
function decodeHtmlEntities(text: string): string {
  let result = text

  // 1. 先处理双重编码（如 &amp;lt; → &lt;）
  // 最多处理 3 层嵌套
  for (let i = 0; i < 3; i++) {
    const prev = result
    result = result.replace(/&amp;/g, '&')
    if (prev === result) break
  }

  // 2. 解码十六进制实体 &#xNN; 或 &#XNN;
  result = result.replace(/&#[xX]([0-9a-fA-F]+);/g, (_, hex) => {
    return String.fromCharCode(parseInt(hex, 16))
  })

  // 3. 解码十进制实体 &#NN;
  result = result.replace(/&#(\d+);/g, (_, dec) => {
    return String.fromCharCode(parseInt(dec, 10))
  })

  // 4. 解码常用命名实体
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

/**
 * 已知的 HTML 标签白名单（可能出现在代码块中的格式化标签）
 * 只移除这些标签，避免误删代码中的泛型语法如 List<String>
 */
const KNOWN_HTML_TAGS = [
  // 文本格式化
  'span', 'em', 'strong', 'b', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark',
  'sub', 'sup', 'small', 'big', 'font', 'a',
  // 代码相关
  'code', 'pre', 'kbd', 'samp', 'var', 'tt',
  // 块级元素
  'div', 'p', 'section', 'article', 'header', 'footer', 'aside', 'nav',
  'main', 'figure', 'figcaption', 'blockquote', 'address',
  // 列表
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  // 表格
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  // 换行/分隔
  'br', 'hr', 'wbr',
  // 其他
  'abbr', 'acronym', 'cite', 'dfn', 'q', 'time', 'ruby', 'rt', 'rp',
  'bdi', 'bdo', 'data', 'meter', 'progress', 'output', 'details', 'summary',
  // 微信特殊标签
  'mpvoice', 'mpprofile', 'qqmusic', 'mpcps',
]

/**
 * 从 HTML 中安全提取代码文本
 *
 * 策略：
 * 1. 先用占位符保护 HTML 实体编码的 < > （如 &lt; &gt;）
 * 2. 只移除已知的 HTML 标签（白名单），保留代码中的泛型语法
 * 3. 恢复占位符并解码所有 HTML 实体
 */
function extractCodeText(html: string): string {
  const LT_PLACEHOLDER = '\x00__CODE_LT__\x00'
  const GT_PLACEHOLDER = '\x00__CODE_GT__\x00'

  let text = html

  // 1. 保护所有表示 < > 的 HTML 实体（它们是代码内容，不是标签）
  // 命名实体
  text = text.replace(/&lt;/gi, LT_PLACEHOLDER)
  text = text.replace(/&gt;/gi, GT_PLACEHOLDER)
  // 十进制实体 &#60; &#62;
  text = text.replace(/&#0*60;/gi, LT_PLACEHOLDER)
  text = text.replace(/&#0*62;/gi, GT_PLACEHOLDER)
  // 十六进制实体 &#x3C; &#x3E;
  text = text.replace(/&#x0*3[cC];/gi, LT_PLACEHOLDER)
  text = text.replace(/&#x0*3[eE];/gi, GT_PLACEHOLDER)

  // 2. 只移除已知的 HTML 标签（白名单方式）
  // 这样可以保留代码中的泛型语法如 List<String>, Map<K, V> 等
  const tagPattern = KNOWN_HTML_TAGS.join('|')
  // 匹配开标签: <tagname ...> 或自闭合 <tagname ... />
  text = text.replace(new RegExp(`<(${tagPattern})\\b[^>]*\\/?>`, 'gi'), '')
  // 匹配闭标签: </tagname>
  text = text.replace(new RegExp(`<\\/(${tagPattern})>`, 'gi'), '')

  // 3. 恢复占位符为实际的 < > 字符
  text = text.replace(new RegExp(LT_PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<')
  text = text.replace(new RegExp(GT_PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '>')

  // 4. 解码剩余的 HTML 实体
  text = decodeHtmlEntities(text)

  return text
}

/**
 * 修复代码块中未转义的 < 字符
 * 在 DOM 解析之前调用，防止浏览器将 < 误认为标签开始而截断内容
 *
 * 策略：在 <pre> 和 <code> 标签内，将看起来不像 HTML 标签的 < 转义为 &lt;
 */
export function fixUnescapedLtInCode(html: string): string {
  // 处理 <pre>...</pre> 块
  let result = html.replace(/<pre([^>]*)>([\s\S]*?)<\/pre>/gi, (_match, attrs, content) => {
    const fixedContent = escapeNonTagLt(content)
    return `<pre${attrs}>${fixedContent}</pre>`
  })

  // 处理独立的 <code>...</code> 块（不在 pre 内的）
  result = result.replace(/<code([^>]*)>([\s\S]*?)<\/code>/gi, (_match, attrs, content) => {
    const fixedContent = escapeNonTagLt(content)
    return `<code${attrs}>${fixedContent}</code>`
  })

  return result
}

/**
 * 转义不是 HTML 标签的 < 字符
 * HTML 标签的特征：< 后紧跟字母或 /
 */
function escapeNonTagLt(content: string): string {
  // 匹配 < 后面不是字母、/ 或 ! 的情况（不是有效标签开始）
  // 例如：< 5, < =, <=, < b (空格后字母)
  return content.replace(/<(?![a-zA-Z\/!])/g, '&lt;')
}

/**
 * 从 HTML 代码块中提取纯文本（更安全的方式）
 * 先处理换行标签，再提取文本
 * @exported 供其他模块使用
 */
export function extractCodeFromHtml(html: string): string {
  let text = html
    // 保留换行标签的换行效果
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    // 移除 code 标签但保留内容
    .replace(/<\/?code[^>]*>/gi, '')

  // 提取代码文本（处理实体和标签）
  text = extractCodeText(text)

  return text.trim()
}

/**
 * 转换选项
 */
export interface TurndownOptions {
  /** 标题样式: setext (===) 或 atx (#) */
  headingStyle?: 'setext' | 'atx'
  /** 水平线样式 */
  hr?: string
  /** 粗体分隔符 */
  bulletListMarker?: '-' | '+' | '*'
  /** 代码块样式 */
  codeBlockStyle?: 'indented' | 'fenced'
  /** 代码块围栏符号 */
  fence?: '```' | '~~~'
  /** 强调分隔符 */
  emDelimiter?: '_' | '*'
  /** 粗体分隔符 */
  strongDelimiter?: '__' | '**'
  /** 链接样式 */
  linkStyle?: 'inlined' | 'referenced'
  /** 链接引用样式 */
  linkReferenceStyle?: 'full' | 'collapsed' | 'shortcut'
}

/**
 * 规范化单元格内容
 * markdown 表格要求每行单元格在同一行，且 `|` 需转义
 * - 去首尾空白
 * - 转义管道符
 * - 换行 → <br>（保留视觉换行；CSDN/标准 markdown 渲染器在表格单元格内支持 <br>）
 * - 合并多余空白
 */
function normalizeCellContent(content: string): string {
  let result = content.replace(/^\s+|\s+$/g, '')
  result = result.replace(/\|/g, '\\|')
  result = result.replace(/\s*\r?\n\s*/g, '<br>')
  result = result.replace(/[ \t]{2,}/g, ' ')
  return result
}

/**
 * 表格单元格处理
 */
function cell(content: string, node: Element): string {
  const normalized = normalizeCellContent(content)
  // 计算元素在兄弟元素中的位置
  // 使用 querySelectorAll 获取所有同级 th/td（更可靠）
  const parent = node.parentNode as Element | null
  if (!parent) {
    return '| ' + normalized + ' |'
  }
  const siblings = parent.querySelectorAll('th, td')
  const index = Array.from(siblings).indexOf(node)
  const prefix = index === 0 ? '| ' : ' '
  return prefix + normalized + ' |'
}

/**
 * 添加表格和代码块扩展规则
 */
function addExtensionRules(turndownService: TurndownService): void {
  // figure 元素 - 直接透传内容（常包裹 table）
  turndownService.addRule('figure', {
    filter: 'figure',
    replacement: function(content) {
      return content
    }
  })

  // figcaption 元素 - 转为斜体文本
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

  // 表格单元格
  turndownService.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: function(content, node) {
      return cell(content, node as Element)
    }
  })

  // 表格行
  turndownService.addRule('tableRow', {
    filter: 'tr',
    replacement: function(content, node) {
      const tr = node as Element
      let borderCells = ''
      const alignMap: Record<string, string> = { left: ':---', right: '---:', center: ':---:' }

      if (tr.closest('table')?.querySelector('tr') === tr) {
        // 使用 querySelectorAll 获取所有 th/td（兼容 linkedom）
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

  // 表格
  turndownService.addRule('table', {
    filter: 'table',
    replacement: function(content) {
      // 确保没有空行
      content = content.replace(/\n\n/g, '\n')
      return '\n\n' + content + '\n\n'
    }
  })

  // 表格区段
  turndownService.addRule('tableSection', {
    filter: ['thead', 'tbody', 'tfoot'],
    replacement: function(content) {
      return content
    }
  })

  // 代码块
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
        // 多个 code 标签，提取每个的文本并用换行连接
        const lines: string[] = []
        codeElements.forEach((codeEl) => {
          lines.push(codeEl.textContent || '')
        })
        text = lines.join('\n')
      } else {
        text = pre.textContent || ''
      }

      // 清理文本
      text = text
        .replace(/\r\n/g, '\n')  // 统一换行符
        .replace(/\r/g, '\n')    // 处理旧 Mac 换行符
        .replace(/^\n+/, '')     // 移除开头空行
        .replace(/\n+$/, '')     // 移除结尾空行

      // 空代码块不输出
      if (!text.trim()) {
        return ''
      }

      // 清理语言标识（只保留字母数字和常见字符）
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

  // 源平台链接清理（站内链接去除、跳转中转还原）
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

}

/** Turndown 会转义文本中的反斜杠和下划线，但 LaTeX 公式需要保留原文。 */
function preserveLatexFormulas(turndownService: TurndownService): void {
  const escapeText = turndownService.escape.bind(turndownService)
  // 行内公式沿用 pandoc 规则：开头 $ 后不能是空白，结尾 $ 前不能是空白、后不能紧跟数字，
  // 避免把 "$5 ... $10" 这类金额当作公式而跳过 Markdown 转义。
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

/**
 * 创建配置好的 Turndown 实例
 */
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

  // 添加扩展规则
  addExtensionRules(turndownService)
  preserveLatexFormulas(turndownService)

  return turndownService
}

/**
 * HTML 转 Markdown
 * 使用 linkedom 解析 HTML，兼容 Service Worker 环境
 */
export function htmlToMarkdown(html: string, options: TurndownOptions = {}): string {
  const doc = typeof document === 'undefined' ? parseHTML('<html></html>').document : document
  const container = doc.createElement('div')
  container.innerHTML = html
  container.querySelectorAll('ul[class*="code-snippet__line-index"]').forEach(el => el.remove())
  return createTurndownService(options).turndown(container)
}

/**
 * 从 className 提取编程语言
 */
function extractLangFromClass(className: string): string {
  if (!className) return ''

  const patterns = [
    /language-(\w+)/i,           // language-javascript
    /lang-(\w+)/i,               // lang-js
    /\bhljs\s+(\w+)/i,           // hljs javascript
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

/**
 * 默认的 Turndown 实例（可复用）
 */
let defaultService: TurndownService | null = null

/**
 * 获取默认 Turndown 实例
 */
export function getDefaultTurndownService(): TurndownService {
  if (!defaultService) {
    defaultService = createTurndownService()
  }
  return defaultService
}

// 导出 TurndownService 类型供外部使用
export { TurndownService }

/**
 * HTML 转 Markdown（使用原生 DOM）
 * 适用于 Content Script / 页面环境，利用浏览器原生 DOM
 */
export function htmlToMarkdownNative(html: string, options: TurndownOptions = {}): string {
  return htmlToMarkdown(html, options)
}

// ============ Markdown → HTML ============

import { marked } from 'marked'

/**
 * Markdown 转 HTML
 */
export function markdownToHtml(markdown: string): string {
  return marked.parse(markdown, { async: false }) as string
}

/**
 * HTML 标准化
 * 通过 HTML → Markdown → HTML 往返转换，清理所有多余结构
 */
export function normalizeHtml(html: string, options: TurndownOptions = {}): string {
  const markdown = htmlToMarkdown(html, options)
  return markdownToHtml(markdown)
}
