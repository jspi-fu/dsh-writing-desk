import Defuddle from 'defuddle'
import { createLogger } from '../logger'
import { detectCodeLang } from '../code-language'
import { findInnerLineNumberColumns } from '../line-number-columns'

const logger = createLogger('Reader')

export interface ReaderResult {
  title: string
  content: string
  textContent?: string
  excerpt?: string
  leadingImage?: string
  mainImage?: string
  byline?: string
  siteName?: string
  dir?: string
  isLTR?: boolean
  nextPage?: string
  pageNumber?: number
  extractor: 'safari-reader' | 'defuddle' | 'readability' | 'article-tag'
}

declare global {
  class ReaderArticleFinder {
    constructor(doc: Document)
    isReaderModeAvailable(): boolean | null
    adoptableArticle(force?: boolean): HTMLElement | null
    articleTitle(): string | undefined
    articleTextContent(): string | undefined
    pageDescription(): string | undefined
    mainImageNode(): HTMLImageElement | null
    leadingImage: HTMLImageElement | null
    pageNumber: number
    nextPageURL(): string | null
    articleIsLTR(): boolean
  }

  class Readability {
    constructor(doc: Document, options?: object)
    parse(): {
      title: string
      content: string
      textContent: string
      excerpt: string
      byline: string | null
      siteName: string | null
      dir: string | null
    } | null
  }
}

function getImageUrl(node: HTMLImageElement | null): string | undefined {
  if (!node) return undefined

  const src = node.getAttribute('data-src') || node.src
  if (src && src.startsWith('data:image')) return undefined

  return src || undefined
}

function processLazyImages(container: HTMLElement): void {
  const images = container.querySelectorAll('img')

  images.forEach((img) => {
    const realSrc =
      img.getAttribute('data-src') ||
      img.getAttribute('data-original') ||
      img.getAttribute('data-actualsrc') ||
      img.getAttribute('_src') ||
      img.src

    if (realSrc && !realSrc.startsWith('data:image/svg')) {
      img.setAttribute('src', realSrc)
    }

    img.removeAttribute('data-src')
    img.removeAttribute('data-original')
    img.removeAttribute('data-actualsrc')
    img.removeAttribute('_src')
    img.removeAttribute('data-ratio')
    img.removeAttribute('data-w')
    img.removeAttribute('data-type')
    img.removeAttribute('data-s')
  })
}

function processLinks(container: HTMLElement): void {
  container.querySelectorAll('a').forEach((a) => {
    a.setAttribute('href', a.href)
    if (a.target === '' || a.target.toLowerCase() === '_self') {
      a.setAttribute('target', '_top')
    }
  })

  container.querySelectorAll('img').forEach((img) => {
    img.setAttribute('src', img.src)
  })
}

interface ElementBackup {
  element: Element
  originalHTML: string
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function backupAndReplaceCodeBlocks(): ElementBackup[] {
  const backups: ElementBackup[] = []

  const GUTTER_SELECTORS = [
    '.gutter',
    '.line-numbers-rows',
    '.hljs-ln-numbers',
    '.code-snippet__line-index',
    '[class*="line-number"]',
    '[class*="lineNumber"]',
  ].join(', ')

  document.querySelectorAll('pre').forEach((pre) => {
    const gutterEls = Array.from(new Set([
      ...Array.from(pre.querySelectorAll(GUTTER_SELECTORS)),
      ...findInnerLineNumberColumns(pre),
    ]))
    gutterEls.forEach(el => (el as HTMLElement).style.display = 'none')

    const code = pre.querySelector('code')
    const targetEl = (code || pre) as HTMLElement

    const hasNestedBlock = code && (
      code.querySelector('div') ||
      code.querySelector('code[style*="display: block"], code[style*="display:block"]')
    )

    const text = targetEl.innerText

    gutterEls.forEach(el => (el as HTMLElement).style.display = '')

    if (!text.trim()) return

    let cleanedText = text.replace(/^\n+/, '').replace(/\n+$/, '')

    if (hasNestedBlock) {
      cleanedText = cleanedText.replace(/\n{2,}/g, '\n')
    }

    logger.debug('[Reader CodeBlock] original:', pre.innerHTML.slice(0, 100))
    logger.debug('[Reader CodeBlock] cleaned text:', cleanedText.slice(0, 100))

    backups.push({
      element: pre,
      originalHTML: pre.innerHTML,
    })

    const language = detectCodeLang(pre)
    pre.innerHTML = `<code>${escapeHtml(cleanedText)}</code>`
    if (language) pre.querySelector('code')!.setAttribute('data-lang', language)
  })

  return backups
}

function restoreCodeBlocks(backups: ElementBackup[]): void {
  backups.forEach(({ element, originalHTML }) => {
    element.innerHTML = originalHTML
  })
}

type KatexBackup = ElementBackup

function unicodeToLatex(latex: string): string {
  const greekMap: Record<string, string> = {
    'Α': 'A', 'Β': 'B', 'Γ': '\\Gamma', 'Δ': '\\Delta',
    'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Θ': '\\Theta',
    'Ι': 'I', 'Κ': 'K', 'Λ': '\\Lambda', 'Μ': 'M',
    'Ν': 'N', 'Ξ': '\\Xi', 'Ο': 'O', 'Π': '\\Pi',
    'Ρ': 'P', 'Σ': '\\Sigma', 'Τ': 'T', 'Υ': '\\Upsilon',
    'Φ': '\\Phi', 'Χ': 'X', 'Ψ': '\\Psi', 'Ω': '\\Omega',
    'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta',
    'ε': '\\epsilon', 'ζ': '\\zeta', 'η': '\\eta', 'θ': '\\theta',
    'ι': '\\iota', 'κ': '\\kappa', 'λ': '\\lambda', 'μ': '\\mu',
    'ν': '\\nu', 'ξ': '\\xi', 'ο': 'o', 'π': '\\pi',
    'ρ': '\\rho', 'σ': '\\sigma', 'τ': '\\tau', 'υ': '\\upsilon',
    'φ': '\\phi', 'χ': '\\chi', 'ψ': '\\psi', 'ω': '\\omega',
    'ϕ': '\\varphi', 'ϵ': '\\varepsilon', 'ϑ': '\\vartheta',
    'ϖ': '\\varpi', 'ϱ': '\\varrho', 'ς': '\\varsigma',
  }

  return latex.replace(/[Α-Ωα-ωϕϵϑϖϱς]/g, (char) => greekMap[char] || char)
}

function extractLatex(container: Element): string | null {
  let latex: string | null = null

  const annotation = container.querySelector('annotation[encoding="application/x-tex"]')
  if (annotation?.textContent) {
    latex = annotation.textContent.trim()
  } else {
    const mathml = container.querySelector('.katex-mathml')
    if (mathml?.textContent) {
      const text = mathml.textContent.trim()

      const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0)
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]
        if (line.includes('\\') || /[\^_{}]/.test(line)) {
          latex = line
          break
        }
      }

      if (!latex && lines.length > 0) {
        latex = lines[lines.length - 1]
      }
    }
  }

  return latex ? unicodeToLatex(latex) : null
}

function backupAndReplaceKatex(): KatexBackup[] {
  const backups: KatexBackup[] = []

  document.querySelectorAll('.katex-display, .katex--display').forEach((katexDisplay) => {
    const latex = extractLatex(katexDisplay)
    if (latex) {
      backups.push({
        element: katexDisplay,
        originalHTML: katexDisplay.innerHTML,
      })
      katexDisplay.innerHTML = `$$${latex}$$`
    }
  })

  document.querySelectorAll('.katex--inline').forEach((katexInline) => {
    const latex = extractLatex(katexInline)
    if (latex) {
      backups.push({
        element: katexInline,
        originalHTML: katexInline.innerHTML,
      })
      katexInline.innerHTML = `$${latex}$`
    }
  })

  document.querySelectorAll('.katex:not(.katex-display .katex):not(.katex--display .katex):not(.katex--inline .katex)').forEach((katex) => {
    const latex = extractLatex(katex)
    if (latex) {
      backups.push({
        element: katex,
        originalHTML: katex.innerHTML,
      })
      katex.innerHTML = `$${latex}$`
    }
  })

  return backups
}

function restoreKatex(backups: KatexBackup[]): void {
  backups.forEach(({ element, originalHTML }) => {
    element.innerHTML = originalHTML
  })
}

function scoreResult(result: ReaderResult): number {
  let score = 0
  const text = result.textContent || ''
  const html = result.content || ''

  const len = text.length
  if (len > 200) score += 20
  if (len > 500) score += 10
  if (len > 50000) score -= 10

  const density = html.length > 0 ? text.length / html.length : 0
  score += Math.min(Math.round(density * 50), 30)

  if (/<h[1-3]/i.test(html)) score += 10
  if (/<pre/i.test(html)) score += 5
  if (/<img/i.test(html)) score += 5

  if (result.title && result.title !== document.title) score += 5
  if (result.excerpt) score += 3
  if (result.byline) score += 2

  return score
}

function extractWithSafariReader(): ReaderResult | null {
  try {
    const reader = new ReaderArticleFinder(document)

    if (!reader.isReaderModeAvailable()) {
      return null
    }

    const articleNode = reader.adoptableArticle(true)
    if (!articleNode) {
      return null
    }

    const cloned = articleNode.cloneNode(true) as HTMLElement
    processLazyImages(cloned)
    processLinks(cloned)

    return {
      title: reader.articleTitle() || document.title,
      content: cloned.outerHTML,
      textContent: reader.articleTextContent(),
      excerpt: reader.pageDescription(),
      leadingImage: getImageUrl(reader.leadingImage),
      mainImage: getImageUrl(reader.mainImageNode()),
      isLTR: reader.articleIsLTR(),
      nextPage: reader.nextPageURL() || undefined,
      pageNumber: reader.pageNumber,
      extractor: 'safari-reader',
    }
  } catch (e) {
    logger.error('Safari ReaderArticleFinder error:', e)
    return null
  }
}

function extractWithDefuddle(): ReaderResult | null {
  try {
    const docClone = document.cloneNode(true) as Document
    docClone.querySelectorAll('[data-wechatsync-ui]').forEach(el => el.remove())
    const defuddle = new Defuddle(docClone, {
      standardize: false,
      url: window.location.href,
    })
    const result = defuddle.parse()

    if (!result.content) {
      return null
    }

    const container = document.createElement('div')
    container.innerHTML = result.content
    processLazyImages(container)
    processLinks(container)

    const textContent = container.textContent || undefined

    const firstImg = container.querySelector('img')
    const leadingImage = firstImg?.src || result.image || undefined

    return {
      title: result.title || document.title,
      content: container.innerHTML,
      textContent,
      excerpt: result.description || undefined,
      byline: result.author || undefined,
      siteName: result.site || undefined,
      leadingImage,
      mainImage: leadingImage,
      extractor: 'defuddle',
    }
  } catch (e) {
    logger.error('Defuddle error:', e)
    return null
  }
}

function extractWithReadability(): ReaderResult | null {
  try {
    const docClone = document.cloneNode(true) as Document
    docClone.querySelectorAll('[data-wechatsync-ui]').forEach(el => el.remove())
    const reader = new Readability(docClone)
    const article = reader.parse()

    if (!article) {
      return null
    }

    const container = document.createElement('div')
    container.innerHTML = article.content
    processLazyImages(container)
    processLinks(container)

    const firstImg = container.querySelector('img')
    const leadingImage = firstImg?.src || undefined

    return {
      title: article.title || document.title,
      content: container.innerHTML,
      textContent: article.textContent,
      excerpt: article.excerpt,
      byline: article.byline || undefined,
      siteName: article.siteName || undefined,
      dir: article.dir || undefined,
      leadingImage,
      mainImage: leadingImage,
      extractor: 'readability',
    }
  } catch (e) {
    logger.error('Readability error:', e)
    return null
  }
}

function extractWithArticleTag(): ReaderResult | null {
  const articleEl = document.querySelector('article')
  if (!articleEl) {
    return null
  }

  try {
    const cloned = articleEl.cloneNode(true) as HTMLElement
    processLazyImages(cloned)
    processLinks(cloned)

    const firstImg = cloned.querySelector('img')
    const leadingImage = firstImg?.src || undefined

    const description = document.querySelector('meta[name="description"]')?.getAttribute('content')

    return {
      title: document.title,
      content: cloned.outerHTML,
      textContent: cloned.textContent || undefined,
      excerpt: description || undefined,
      leadingImage,
      mainImage: leadingImage,
      extractor: 'article-tag',
    }
  } catch (e) {
    logger.error('ArticleTag error:', e)
    return null
  }
}

export function extractArticle(): ReaderResult | null {
  const codeBlockBackup = backupAndReplaceCodeBlocks()
  const katexBackup = backupAndReplaceKatex()

  try {
    const safariResult = extractWithSafariReader()
    const defuddleResult = extractWithDefuddle()
    const readabilityResult = extractWithReadability()

    restoreKatex(katexBackup)
    restoreCodeBlocks(codeBlockBackup)

    const candidates: { result: ReaderResult; score: number }[] = []
    if (safariResult) candidates.push({ result: safariResult, score: scoreResult(safariResult) })
    if (defuddleResult) candidates.push({ result: defuddleResult, score: scoreResult(defuddleResult) })
    if (readabilityResult) candidates.push({ result: readabilityResult, score: scoreResult(readabilityResult) })

    if (candidates.length > 0) {
      const scoreLog = candidates.map(c => `${c.result.extractor}=${c.score}`).join(', ')
      logger.debug(`Score: ${scoreLog}`)

      candidates.sort((a, b) => b.score - a.score)
      logger.debug(`Winner: ${candidates[0].result.extractor}`)
      return candidates[0].result
    }

    const articleTagResult = extractWithArticleTag()
    if (articleTagResult) {
      logger.debug('Extracted with <article> tag (fallback)')
      return articleTagResult
    }

    logger.debug('No article found')
    return null
  } catch (e) {
    restoreKatex(katexBackup)
    restoreCodeBlocks(codeBlockBackup)
    logger.error('extractArticle error:', e)
    return null
  }
}

export function isArticleAvailable(): boolean {
  try {
    const reader = new ReaderArticleFinder(document)
    if (reader.isReaderModeAvailable()) {
      return true
    }
  } catch (e) {
  }

  return !!document.querySelector('article')
}
