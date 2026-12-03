import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderInline, renderPage } from '../client/template.js'

// 同一篇 Markdown 的投递正文，应该原样出现在阅读预览里。
function article(markdown) {
  const html = renderInline(markdown, 'plain')
  assert.ok(renderPage(markdown, 'plain').includes(html), '预览与投递正文不一致')
  return html
}

test('链接保留完整的查询参数，HTML 中的 & 只转义一次', () => {
  const html = article('看[这篇](https://example.com/path?a=1&b=2)文章。')
  assert.match(html, /<a\b[^>]*\bhref="https:\/\/example\.com\/path\?a=1&amp;b=2"[^>]*>这篇<\/a>/)
})

test('不安全的链接不是可点击的锚点，文字仍可读', () => {
  const html = article('[点我](javascript:alert(1))')
  assert.doesNotMatch(html, /<a\b/i)
  assert.match(html, /点我/)
})

test('带语言的围栏保留代码换行，HTML 作为文本显示', () => {
  const html = article('```html\n<b>第一行</b>\n第二行 & 第三行\n```')
  assert.match(html, /<pre\b[^>]*><code\b[^>]*>&lt;b&gt;第一行&lt;\/b&gt;\n第二行 &amp; 第三行\n<\/code><\/pre>/)
})

test('无语言的围栏是独立代码块，前后段落不被吞并', () => {
  const html = article('前文\n\n```\n裸代码\n```\n\n后文')
  assert.match(html, /<p\b[^>]*>前文<\/p>\s*<pre\b[^>]*><code\b[^>]*>裸代码\n<\/code><\/pre>\s*<p\b[^>]*>后文<\/p>/)
})

test('混排时引用、列表及表格保留各自的正文结构', () => {
  const html = article('## 标题\n\n> 引用\n\n- **粗** 与 `码`\n\n|甲|乙|\n|---|---|\n|1|2|')
  assert.match(html, /<h2\b[^>]*>标题<\/h2>/)
  assert.match(html, /<blockquote\b[^>]*>\s*<p\b[^>]*>引用<\/p>\s*<\/blockquote>/)
  assert.match(html, /<li\b[^>]*><strong\b[^>]*>粗<\/strong> 与 <code\b[^>]*>码<\/code><\/li>/)
  assert.match(html, /<th\b[^>]*>甲<\/th>/)
  assert.match(html, /<td\b[^>]*>2<\/td>/)
})
