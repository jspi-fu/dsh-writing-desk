import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build, loadConfigFromFile } from 'vite'
import { extractArticle } from '../src/lib/reader'
import { cloneArticleContent, preprocessContentDOM, preprocessForPlatform } from '../src/lib/content-processor'

vi.unmock('@wechatsync/core')
// Readability 会清理 class；保留这一真实边界行为，验证语言信息能穿过提取链。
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
// 中文路径经 Vite 的 URL 编码后会找不到文件；用 data URL 绕开 Vite 的模块解析。
const workerSource = await readFile(workerEntry, 'utf8')
const { parseHTML } = await import(
  `data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`
)

it('keeps escaped code in the ZIP exported by the browser worker bundle', async () => {
  const config = await loadConfigFromFile({ command: 'build', mode: 'production' }, resolve(__dirname, '../vite.config.ts'))
  const buildResult = await build({
    configFile: false,
    resolve: config?.config.resolve,
    define: config?.config.define,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: resolve(__dirname, '../../core/src/adapters/platforms/zip-download.ts'), formats: ['es'] },
    },
  })
  const output = Array.isArray(buildResult) ? buildResult[0] : buildResult
  const chunk = 'output' in output && output.output.find(file => file.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('ZIP adapter bundle not found')
  expect(typeof document).toBe('undefined')
  expect(typeof window).toBe('undefined')
  const bundle = `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`
  const { ZipDownloadAdapter } = await import(bundle).catch(error => { throw new Error(error.message) })
  const download = vi.fn(async (_blob: Blob) => 1)
  const adapter = new ZipDownloadAdapter()
  await adapter.init({ downloads: { download } })
  expect(await adapter.publish({ title: 'Types', html: '<pre data-lang="java">List&lt;String&gt;</pre>' })).toMatchObject({ success: true })
  const zip = await requireCore('jszip').loadAsync(await download.mock.calls[0][0].arrayBuffer())
  expect(await zip.file('article.md').async('string')).toContain('```java\nList<String>\n```')
}, 30000)

describe('文章提取到平台预处理的代码语言保真', () => {
  beforeEach(() => {
    const { document } = parseHTML('<html><head><title>测试文章</title></head><body></body></html>')
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', { location: { href: 'https://example.test/article' } })
    vi.stubGlobal('NodeFilter', { SHOW_COMMENT: 128 })
    vi.stubGlobal(
      'Readability',
      class {
        parse() {
          return null
        }
      }
    )
    vi.stubGlobal(
      'ReaderArticleFinder',
      class {
        leadingImage = null
        pageNumber = 1
        isReaderModeAvailable() {
          return true
        }
        adoptableArticle() {
          const article = document.querySelector('article')?.cloneNode(true) as HTMLElement
          article
            ?.querySelectorAll('[class]')
            .forEach((element) => element.removeAttribute('class'))
          return article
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
      }
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it('只从提取副本清除无 class 的代码行号，保留正文列表和源页面', () => {
    document.body.innerHTML = '<article><ul><li>1</li><li>2</li></ul><pre class="highlight"><code class="language-java">List&lt;String&gt; names;\nreturn names;</code></pre><ol><li>1. Open the file</li><li>2. Read it</li></ol></article>'
    const article = document.querySelector('article')!
    const original = article.innerHTML
    const originalCode = article.querySelector('code')
    const clone = cloneArticleContent(article)
    preprocessContentDOM(clone)
    expect(clone.querySelector('ul')).toBeNull()
    expect(clone.querySelector('ol')?.textContent).toBe('1. Open the file2. Read it')
    expect(clone.querySelector('pre')?.textContent).toBe('List<String> names;\nreturn names;')
    const { markdown } = preprocessForPlatform(clone.innerHTML, { outputFormat: 'markdown' })
    expect(markdown).toContain('```java\nList<String> names;\nreturn names;\n```')
    expect(markdown).not.toMatch(/^\s*[-*]\s+[12]\s*$/m)
    expect(article.innerHTML).toBe(original)
    expect(article.querySelector('code')).toBe(originalCode)
  })

  it('未经过页面简化的离屏代码在 HTML 与 Markdown 中保留 br、实体和语言', () => {
    const container = document.createElement('div')
    container.innerHTML = '<pre><code class="lang-java"><span>List&lt;String&gt;</span> a;<br>return a &amp; b;</code></pre>'
    const pre = container.querySelector('pre')!
    Object.defineProperty(pre, 'innerText', { get: () => pre.textContent })
    expect(pre.isConnected).toBe(false)
    preprocessContentDOM(container)
    expect(pre.textContent).toBe('List<String> a;\nreturn a & b;')
    expect(pre.innerHTML).toContain('List&lt;String&gt; a;\nreturn a &amp; b;')
    const { html, markdown } = preprocessForPlatform(container.innerHTML, { outputFormat: 'markdown' })
    expect(html).toContain('class="language-java"')
    expect(html).toContain('List&lt;String&gt; a;\nreturn a &amp; b;')
    expect(markdown).toContain('```java\nList<String> a;\nreturn a & b;\n```')
  })

  it.each([
    ['class="language-java"', 'java'],
    ['class="language-markdown"', 'markdown'],
    ['class="lang-python"', 'python'],
    ['data-lang="go"', 'go'],
  ])('保留 code 的 %s，并恢复原始页面', (attributes, language) => {
    document.body.innerHTML = `<article><h1>测试文章</h1><pre><code ${attributes}>code value</code></pre></article>`
    const original = document.body.innerHTML
    const article = extractArticle()
    expect(article).not.toBeNull()
    expect(article!.extractor).toBe('safari-reader')
    const container = document.createElement('div')
    container.innerHTML = article!.content
    preprocessContentDOM(container)
    const result = preprocessForPlatform(container.innerHTML, { outputFormat: 'markdown' })
    expect(result.markdown).toContain('```' + language + '\ncode value\n```')
    expect(document.body.innerHTML).toBe(original)
  })
})
