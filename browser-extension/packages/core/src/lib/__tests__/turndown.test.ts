import { describe, it, expect, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import JSZip from 'jszip'
import { ZipDownloadAdapter } from '../../adapters/platforms/zip-download'
import type { RuntimeInterface } from '../../runtime/interface'
import { createTurndownService, htmlToMarkdown, htmlToMarkdownNative, markdownToHtml } from '../turndown'

describe('htmlToMarkdown', () => {
  const articleHtml = '<h1>Types</h1><p>Use <strong>collections</strong> &amp; maps: List&lt;String&gt;.</p><p><code>List&lt;String&gt;</code></p><pre data-lang="java"><code>List&lt;String&gt; names;\nif (a &lt; b) return;</code></pre>'

  it('keeps headings, text, inline and fenced code equivalent with and without a document', () => {
    const { document } = parseHTML('<html></html>')
    const options = { headingStyle: 'setext', strongDelimiter: '__' } as const
    const expected = 'Types\n=====\n\nUse __collections__ & maps: List<String\\>.\n\n`List<String>`\n\n```java\nList<String> names;\nif (a < b) return;\n```'
    expect(typeof globalThis.document).toBe('undefined')
    expect(htmlToMarkdown(articleHtml, options)).toBe(expected)
    expect(htmlToMarkdownNative(articleHtml, options)).toBe(expected)
    vi.stubGlobal('document', document)
    try {
      expect(htmlToMarkdownNative(articleHtml, options)).toBe(expected)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('honors code block style and fences without interpreting code as Markdown', () => {
    const html = '<p>Example</p><pre data-lang="js">a ~~~ b</pre>'
    expect(htmlToMarkdown(html, { fence: '~~~' })).toBe('Example\n\n~~~~js\na ~~~ b\n~~~~')
    expect(htmlToMarkdownNative(html, { codeBlockStyle: 'indented' })).toBe('Example\n\n    a ~~~ b')
  })

  it('keeps generic code in the Markdown actually exported by the ZIP adapter', async () => {
    expect(typeof globalThis.document).toBe('undefined')
    const download = vi.fn(async (_blob: Blob, _filename: string) => 1)
    const adapter = new ZipDownloadAdapter()
    await adapter.init({ downloads: { download } } as unknown as RuntimeInterface)
    expect(await adapter.publish({ title: 'Types', html: articleHtml })).toMatchObject({ success: true })
    const [blob, filename] = download.mock.calls[0]
    expect(filename).toBe('Types.zip')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const markdown = await zip.file('article.md')!.async('string')
    const { document } = parseHTML(markdownToHtml(markdown))
    expect(document.querySelector('p')?.textContent).toBe('Use collections & maps: List<String>.')
    expect(document.querySelector('pre code')?.textContent?.trimEnd()).toBe('List<String> names;\nif (a < b) return;')
  })

  describe('Table conversion', () => {
    it('should convert table with thead to markdown', () => {
      const html = `<table><thead><tr><th>Header 1</th><th>Header 2</th></tr></thead><tbody><tr><td>Cell 1</td><td>Cell 2</td></tr></tbody></table>`
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| Header 1 |')
      expect(markdown).toContain('| Header 2 |')
      expect(markdown).toContain('| --- |')
      expect(markdown).toContain('| Cell 1 |')
      expect(markdown).toContain('| Cell 2 |')
    })

    it('should convert table with th in first row to markdown', () => {
      const html = `
        <table>
          <tr>
            <th>Header A</th>
            <th>Header B</th>
          </tr>
          <tr>
            <td>Data A</td>
            <td>Data B</td>
          </tr>
        </table>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| Header A |')
      expect(markdown).toContain('| Header B |')
      expect(markdown).toContain('| --- |')
      expect(markdown).toContain('| Data A |')
    })

    it('should convert table without th using first row as header (fallback)', () => {
      const html = `
        <table>
          <tr>
            <td>Cell 1</td>
            <td>Cell 2</td>
          </tr>
          <tr>
            <td>Cell 3</td>
            <td>Cell 4</td>
          </tr>
        </table>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| Cell 1 |')
      expect(markdown).toContain('| Cell 2 |')
      expect(markdown).toContain('| --- |')
      expect(markdown).toContain('| Cell 3 |')
      expect(markdown).toContain('| Cell 4 |')
    })

    it('should preserve table alignment markers', () => {
      const html = `
        <table>
          <thead>
            <tr>
              <th align="left">Left</th>
              <th align="center">Center</th>
              <th align="right">Right</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>2</td>
              <td>3</td>
            </tr>
          </tbody>
        </table>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| Left |')
      expect(markdown).toContain('| Center |')
      expect(markdown).toContain('| Right |')
      expect(markdown).toContain(':---')
      expect(markdown).toContain(':---:')
      expect(markdown).toContain('---:')
    })

    it('should escape pipe characters in table cells', () => {
      const html = `
        <table>
          <thead>
            <tr><th>Command</th><th>Description</th></tr>
          </thead>
          <tbody>
            <tr><td>a | b</td><td>OR operation</td></tr>
          </tbody>
        </table>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('a \\| b')
    })

    it('should convert table wrapped in figure element', () => {
      const html = `
        <figure>
          <table>
            <thead>
              <tr>
                <th>指标</th>
                <th>2025</th>
                <th>2024</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>总损失</td>
                <td>$8385万</td>
                <td>$4.42亿</td>
              </tr>
            </tbody>
          </table>
        </figure>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| 指标 |')
      expect(markdown).toContain('| 2025 |')
      expect(markdown).toContain('| 2024 |')
      expect(markdown).toContain('| --- |')
      expect(markdown).toContain('| 总损失 |')
    })

    it('should convert table wrapped in figure with figcaption', () => {
      const html = `
        <figure>
          <table>
            <thead>
              <tr><th>Name</th><th>Value</th></tr>
            </thead>
            <tbody>
              <tr><td>A</td><td>1</td></tr>
            </tbody>
          </table>
          <figcaption>Table 1: Sample data</figcaption>
        </figure>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('| Name |')
      expect(markdown).toContain('| Value |')
      expect(markdown).toContain('| --- |')
      expect(markdown).toContain('*Table 1: Sample data*')
    })
  })

  describe('Special Markdown syntax', () => {
    it('should drop heading permalink anchors and keep heading text', () => {
      const markdown = htmlToMarkdown('<h2 id="why"><a class="anchor" href="#why">为什么</a></h2>')
      expect(markdown).toContain('## 为什么')
      expect(markdown).not.toContain('](http')
    })

    it('should convert highlight, strikethrough, superscript and subscript', () => {
      const markdown = htmlToMarkdown('<p><mark>高亮</mark> <del>删除</del> <s>划掉</s> <sup>上</sup> <sub>下</sub></p>')
      expect(markdown).toContain('==高亮==')
      expect(markdown).toContain('~~删除~~')
      expect(markdown).toContain('~~划掉~~')
      expect(markdown).toContain('<sup>上</sup>')
      expect(markdown).toContain('<sub>下</sub>')
    })

    it('should convert task list items', () => {
      const markdown = htmlToMarkdown('<ul><li><input type="checkbox" checked> 已完成</li><li><p><input type="checkbox"> 未完成</p></li></ul>')
      expect(markdown).toContain('- [x] 已完成')
      expect(markdown).toContain('- [ ] 未完成')
    })

    it('should convert footnote references and footnote list', () => {
      const markdown = htmlToMarkdown('<p>正文<sup id="fnref:1"><a href="#fn:1">1</a></sup></p><ol id="footnotes"><li id="fn:1">脚注内容 <a class="footnote-backref" href="#fnref:1">↩︎</a></li></ol>')
      expect(markdown).toContain('正文[^1]')
      expect(markdown).toContain('[^1]: 脚注内容')
    })

    it('should convert callouts', () => {
      const markdown = htmlToMarkdown('<div class="callout" data-callout="warning" data-callout-fold="-"><div class="callout-title"><div class="callout-title-inner">注意</div></div><div class="callout-content"><p>内容</p></div></div>')
      expect(markdown).toContain('> [!warning]- 注意')
      expect(markdown).toContain('> 内容')
    })

    it('should preserve details blocks', () => {
      const markdown = htmlToMarkdown('<details><summary>更多</summary><p>隐藏内容</p></details>')
      expect(markdown).toContain('<details>')
      expect(markdown).toContain('<summary>更多</summary>')
      expect(markdown).toContain('隐藏内容')
      expect(markdown).toContain('</details>')
    })

    it('should convert MathML to latex', () => {
      const markdown = htmlToMarkdown('<math display="block"><annotation encoding="application/x-tex">E=mc^2</annotation></math>')
      expect(markdown).toContain('$$')
      expect(markdown).toContain('E=mc^2')
    })

    it('should keep tables with merged cells as HTML', () => {
      const markdown = htmlToMarkdown('<table><tr><th colspan="2">标题</th></tr><tr><td>甲</td><td>乙</td></tr></table>')
      expect(markdown).toContain('<table>')
      expect(markdown).toContain('colspan="2"')
    })
  })

  describe('Code blocks', () => {
    it('should convert pre to fenced code block', () => {
      const html = '<pre>const x = 1;</pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('```')
      expect(markdown).toContain('const x = 1;')
    })

    it('should detect language from language-xxx class', () => {
      const html = '<pre><code class="language-javascript">const x = 1;</code></pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('```javascript')
    })

    it('should detect language from lang-xxx class', () => {
      const html = '<pre><code class="lang-python">print("hello")</code></pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('```python')
    })

    it('should detect language from hljs class', () => {
      const html = '<pre><code class="hljs typescript">const x: number = 1;</code></pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('```typescript')
    })

    it('should detect language from data-lang attribute', () => {
      const html = '<pre data-lang="go"><code>func main() {}</code></pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('```go')
    })

    it('should preserve multiline code', () => {
      const html = '<pre><code>line1\nline2\nline3</code></pre>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('line1')
      expect(markdown).toContain('line2')
      expect(markdown).toContain('line3')
    })
  })

  describe('LaTeX formulas', () => {
    it('preserves LaTeX commands and subscripts in dollar formulas', () => {
      const html = '<p>行内 $p=\\frac{c_1}{v}$ 公式</p><p>$$E=mc^2$$</p>'
      const markdown = createTurndownService().turndown(html)
      expect(markdown).toContain('$p=\\frac{c_1}{v}$')
      expect(markdown).toContain('$$E=mc^2$$')
    })

    it('still escapes Markdown syntax outside formulas', () => {
      const html = '<p>普通 *强调* 与 $x_1$</p>'
      const markdown = createTurndownService().turndown(html)
      expect(markdown).toContain('普通 \\*强调\\* 与 $x_1$')
    })

    it('does not treat dollar amounts as formulas', () => {
      const service = createTurndownService()
      expect(service.turndown('<p>售价 $5，原价 *不是强调* 现价 $10</p>')).toBe(
        '售价 $5，原价 \\*不是强调\\* 现价 $10'
      )
      expect(service.turndown('<p>from $5 to [$10] each</p>')).toBe(
        'from $5 to \\[$10\\] each'
      )
    })

    it('should convert block formula script tag', () => {
      const html = '<script type="math/tex; mode=display">E = mc^2</script>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('$$')
      expect(markdown).toContain('E = mc^2')
    })

    it('should convert inline formula script tag', () => {
      const html = '<script type="math/tex">x^2 + y^2 = z^2</script>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('$')
      expect(markdown).toContain('x^2 + y^2 = z^2')
    })
  })

  describe('Basic elements', () => {
    it('should convert headings', () => {
      const html = '<h1>Title</h1><h2>Subtitle</h2><h3>Section</h3>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('# Title')
      expect(markdown).toContain('## Subtitle')
      expect(markdown).toContain('### Section')
    })

    it('should convert bold and italic', () => {
      const html = '<p><strong>bold</strong> and <em>italic</em></p>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('**bold**')
      expect(markdown).toContain('*italic*')
    })

    it('should convert links', () => {
      const html = '<a href="https://example.com">Example</a>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('[Example](https://example.com)')
    })

    it('should convert images', () => {
      const html = '<img src="https://example.com/img.png" alt="Image">'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('![Image](https://example.com/img.png)')
    })

    it('should convert unordered lists', () => {
      const html = '<ul><li>Item 1</li><li>Item 2</li></ul>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toMatch(/-\s+Item 1/)
      expect(markdown).toMatch(/-\s+Item 2/)
    })

    it('should convert blockquotes', () => {
      const html = '<blockquote>Quote text</blockquote>'
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('> Quote text')
    })
  })

  describe('Real-world HTML from web pages', () => {
    it('should handle complex nested structure', () => {
      const html = `
        <div class="article">
          <h1>Article Title</h1>
          <p>This is a <strong>bold</strong> paragraph.</p>
          <ul>
            <li>First item</li>
            <li>Second item with <em>emphasis</em></li>
          </ul>
          <table>
            <thead>
              <tr><th>Name</th><th>Value</th></tr>
            </thead>
            <tbody>
              <tr><td>A</td><td>1</td></tr>
            </tbody>
          </table>
        </div>
      `
      const markdown = htmlToMarkdown(html)
      expect(markdown).toContain('# Article Title')
      expect(markdown).toContain('**bold**')
      const { document } = parseHTML(markdownToHtml(markdown))
      expect(document.querySelector('ul > li')?.textContent).toBe('First item')
      expect(markdown).toContain('*emphasis*')
      expect(markdown).toContain('| Name |')
    })
  })
})
