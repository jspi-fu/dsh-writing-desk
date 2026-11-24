// Markdown 纯函数渲染：从 client/util.js 抽出函数体执行，避免为纯文本测试引入 React/浏览器。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../client/util.js', import.meta.url), 'utf8')
const start = source.indexOf('function safeHref(')
const end = source.indexOf('\n/** 正文长度', start)
assert.ok(start >= 0 && end > start, 'client/util.js 里找不到 Markdown 渲染函数')
const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
const { renderMarkdown } = new Function('escapeHtml', `${source.slice(start, end).replace(/^export /gm, '')}\nreturn { renderMarkdown }`)(escapeHtml)

test('链接渲染成安全的新窗口锚点，query 参数保留', () => {
  const html = renderMarkdown('看[这篇](https://example.com?a=1&b=2)文章。')
  assert.match(html, /<a href="https:\/\/example\.com\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">这篇<\/a>/)
})

test('javascript: 等危险 scheme 只留下文字，不生成 href', () => {
  const html = renderMarkdown('[点我](javascript:alert(1))')
  assert.doesNotMatch(html, /<a /)
  assert.match(html, /点我/)
})

test('围栏代码块保留换行并转义 HTML', () => {
  const html = renderMarkdown('```js\nconst a = 1 < 2\nif (a) console.log("x")\n```')
  assert.match(html, /<pre><code class="language-js">const a = 1 &lt; 2\nif \(a\) console\.log\(&quot;x&quot;\)\n<\/code><\/pre>/)
})

test('无语言标记的围栏代码块也能渲染，且不会被吞进段落', () => {
  const html = renderMarkdown('前文\n\n```\n裸代码\n```\n\n后文')
  assert.match(html, /<pre><code>裸代码\n<\/code><\/pre>/)
  assert.match(html, /<p>前文<\/p>/)
  assert.match(html, /<p>后文<\/p>/)
})

test('原有标题、引用、表格、列表与行内样式不受影响', () => {
  const html = renderMarkdown('## 标题\n\n> 引用\n\n- **粗** 与 `码`\n\n|甲|乙|\n|--|--|\n|1|2|')
  for (const part of ['<h2>标题</h2>', '<blockquote>引用</blockquote>', '<strong>粗</strong>', '<code>码</code>', '<table>', '<th>甲</th>', '<td>2</td>']) {
    assert.ok(html.includes(part), `缺少 ${part}`)
  }
})
