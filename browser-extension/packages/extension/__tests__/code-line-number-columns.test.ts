import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { findInnerLineNumberColumns } from '../src/lib/line-number-columns'
import { preprocessForPlatform } from '../src/lib/content-processor'
import { extractArticle } from '../src/lib/reader'

vi.unmock('@wechatsync/core')
vi.mock('defuddle', () => ({
  default: class {
    parse() {
      return { content: '' }
    }
  },
}))
vi.mock('../src/lib/logger', () => ({
  createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
}))

const requireCore = createRequire(resolve(__dirname, '../../core/package.json'))
const workerEntry = resolve(requireCore.resolve('linkedom/package.json'), '../worker.js')
const workerSource = await readFile(workerEntry, 'utf8')
const { parseHTML } = await import(
  `data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`
)

const DOOCS_HTML = '<pre><code><section style="display:flex"><section><section>1</section><section>2</section></section><section>const a = 1\nconst b = 2</section></section></code></pre>'

describe('代码块内部行号列', () => {
  let document: any

  beforeEach(() => {
    ;({ document } = parseHTML('<html><head><title>测试文章</title></head><body></body></html>'))
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', { location: { href: 'https://example.test/article' } })
    vi.stubGlobal('NodeFilter', { SHOW_COMMENT: 128 })
    vi.stubGlobal('Readability', class {
      parse() {
        return null
      }
    })
    vi.stubGlobal('ReaderArticleFinder', class {
      leadingImage = null
      pageNumber = 1
      isReaderModeAvailable() {
        return true
      }
      adoptableArticle() {
        return document.querySelector('article')?.cloneNode(true) as HTMLElement
      }
      articleTitle() {
        return '测试文章'
      }
      articleTextContent() {
        return document.querySelector('article')?.textContent
      }
      pageDescription() {
        return undefined
      }
      mainImageNode() {
        return null
      }
      articleIsLTR() {
        return true
      }
      nextPageURL() {
        return null
      }
    })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('识别与代码并排的序号列，且不误删内容为 1,2 的代码块', () => {
    const container = document.createElement('div')
    container.innerHTML = DOOCS_HTML
    expect(findInnerLineNumberColumns(container.querySelector('pre')!)).toHaveLength(1)

    const guard = document.createElement('div')
    guard.innerHTML = '<pre><code><div>1</div><div>2</div></code></pre>'
    expect(findInnerLineNumberColumns(guard.querySelector('pre')!)).toHaveLength(0)
  })

  it('预处理后 Markdown 不含行号，只保留代码', () => {
    const { markdown } = preprocessForPlatform(DOOCS_HTML, { outputFormat: 'markdown', processCodeBlocks: true })
    expect(markdown).toContain('const a = 1\nconst b = 2')
    expect(markdown).not.toContain('12const')
  })

  it('阅读器提取时隐藏行号列，并在提取后恢复页面', () => {
    document.body.innerHTML = `<article><h1>测试文章</h1>${DOOCS_HTML}</article>`
    const pre = document.querySelector('pre')!
    const defineInnerText = (el: any) => Object.defineProperty(el, 'innerText', {
      get() {
        if (this.style?.display === 'none') return ''
        const parts: string[] = []
        const walk = (node: any) => {
          if (node.nodeType === 3) {
            parts.push(node.textContent)
            return
          }
          if (node.nodeType !== 1 || node.style?.display === 'none') return
          for (const child of node.childNodes) walk(child)
        }
        walk(this)
        return parts.join('')
      },
    })
    defineInnerText(pre)
    defineInnerText(pre.querySelector('code'))
    const gutter = pre.querySelectorAll('section')[1]

    const article = extractArticle()

    expect(article!.extractor).toBe('safari-reader')
    expect(article).not.toBeNull()
    expect(article!.content).toContain('const a = 1\nconst b = 2')
    expect(article!.content).not.toContain('12const')
    expect(gutter.style.display).toBe('')
  })
})
