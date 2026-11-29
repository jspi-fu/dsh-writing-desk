// 渲染内核的边界(ADR 0026):markdown+令牌 → 全内联样式的自包含 HTML。
// 断言只看外部行为:内联样式、无 <style>、!important、剥 class/id、协议拒绝、HTML 转义、相对引用不改写、六套回落。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEMPLATES, compileTokens, renderArticle, renderInline, renderPage, templateOf } from '../client/template.js'

test('七套模板 id 与名称一个不少,令牌词表闭合', () => {
  assert.deepEqual(TEMPLATES.map(t => t.id), ['plain', 'serif', 'note', 'magazine', 'mono', 'column', 'handlog'])
  assert.deepEqual(TEMPLATES.map(t => t.name), ['素纸', '衬线', '便签', '杂志', '黑白', '专栏', '手帐拼贴'])
  for (const t of TEMPLATES) {
    assert.ok(t.tokens, `${t.id} 缺令牌`)
    // 模板只能是令牌对象,不再有裸 CSS 字符串——越轨样式从源头产不出来
    assert.equal(t.css, undefined, `${t.id} 还带着裸 CSS`)
    for (const key of ['ink', 'inkSecondary', 'inkTertiary', 'inkCaption', 'accent', 'fontFamily']) {
      assert.ok(t.tokens[key], `${t.id} 缺令牌 ${key}`)
    }
  }
})

test('墨阶令牌对齐 DESIGN.md,黑白套是模板自己的覆盖', () => {
  for (const id of ['plain', 'serif', 'note', 'magazine', 'column']) {
    const tokens = templateOf(id).tokens
    assert.equal(tokens.ink, '#1f2329')
    assert.equal(tokens.inkSecondary, '#4e5560')
    assert.equal(tokens.inkTertiary, '#86909c')
    assert.equal(tokens.inkCaption, '#a9b0b8')
  }
  assert.equal(templateOf('mono').tokens.ink, '#111111')
})

test('手帐拼贴:暖棕墨阶、荧光笔 h2、虚线引用、拍立得图卡、点状分割线,全部内联得住', () => {
  const tokens = templateOf('handlog').tokens
  assert.equal(tokens.ink, '#4a4036')
  assert.equal(tokens.accent, '#c0392b')
  const out = renderInline(
    '## 荧光标题\n\n正文带**砖红强调**。\n\n> 贴纸便签\n\n![图](images/x.png)\n\n---',
    'handlog',
  )
  assert.match(out, /color: #b5651d !important/, 'h2 橙棕标题色')
  assert.match(out, /background: linear-gradient\(transparent 38%, rgba\(255, 224, 163, 0\.62\) 38%\) !important/, '荧光笔')
  assert.match(out, /color: #c0392b !important/, '强调砖红')
  assert.match(out, /border: 2px dashed #e0b97d !important/, '虚线便签引用')
  assert.match(out, /border: 8px solid #fffdf7 !important/, '拍立得白框')
  assert.match(out, /rotate\(-1\.2deg\) !important/, '图片微歪')
  assert.match(out, /border-top: 2px dotted #e0b97d !important/, '点状分割线')
  // 胶带压图是伪元素,公众号不认——产物里不许出现 content:
  assert.ok(!out.includes('content:'), '伪元素混进了发布产物')
})

test('未知 id 落默认套,空 id 也落默认套', () => {
  assert.equal(templateOf('不存在').id, 'plain')
  assert.equal(templateOf(undefined).id, 'plain')
  assert.equal(templateOf('serif').id, 'serif')
})

test('编译器按内容块产出样式映射:标题层级、段落、引用、列表、代码、表格、图片、分割线', () => {
  const styles = compileTokens(templateOf('plain').tokens)
  for (const key of ['root', 'h1', 'h2', 'h3', 'p', 'blockquote', 'blockquoteP', 'ul', 'li', 'liP', 'code', 'pre', 'preCode', 'img', 'table', 'th', 'td', 'hr', 'a', 'strong']) {
    assert.ok(styles[key], `编译结果缺 ${key}`)
  }
  assert.match(styles.root['font-size'], /16px/)
  assert.match(styles.h1['font-size'], /22px/)
  assert.equal(styles.img['max-width'], '100%')
})

test('renderArticle 输出全内联样式:有 style、每条声明带 !important、没有 <style> 标签', () => {
  const styles = compileTokens(templateOf('note').tokens)
  const out = renderArticle('# 标题\n\n第一段**粗体**。\n\n> 引用', styles)
  assert.ok((out.match(/style="/g) ?? []).length > 0, '没有任何内联样式')
  assert.ok(out.includes('!important'), '声明没有带 !important')
  assert.ok(!out.includes('<style'), '投递形态不能依赖外部样式表')
  assert.match(out, /<section id="wd" style="/)
})

test('内容元素剥 class 与 id,根壳的 #wd 保留', () => {
  const styles = compileTokens(templateOf('plain').tokens)
  const out = renderArticle('# 标题\n\n段落', styles)
  assert.ok(!out.includes('class='), '正文还带着 class')
  assert.ok(!out.match(/ id="(?!wd)/), '正文还带着非根 id')
})

test('javascript:/data: 链接与图片协议被拒绝,https 与相对引用保留', () => {
  const styles = compileTokens(templateOf('plain').tokens)
  const out = renderArticle(
    '[好链](https://example.com/a)\n[坏链](javascript:alert(1))\n[坏图](data:image/png;base64,AAAA)\n![好图](writing-desk/files/a.png)',
    styles,
  )
  assert.match(out, /href="https:\/\/example\.com\/a"/)
  assert.ok(!out.match(/href="(?:javascript|vbscript|data):/i), '危险协议的 href 漏过去了')
  assert.ok(!out.match(/src="(?:javascript|vbscript|data):/i), '危险协议的 src 漏过去了')
  assert.match(out, /src="writing-desk\/files\/a\.png"/, '相对图片引用被改写了')
})

test('原始 HTML 照旧转义:不放开原生 HTML,脚本进不了纸面', () => {
  const out = renderInline('<script>alert(1)</script><img src=x onerror=alert(1)>', 'plain')
  assert.ok(!out.includes('<script>'))
  assert.ok(!out.includes('<img src=x'))
  assert.match(out, /&lt;script&gt;/)
})

test('六套模板都能渲染同一篇混排正文:每套都产出自包含 HTML 且结构完整', () => {
  const article = [
    '# 大标题',
    '',
    '首段导语,带**粗体**和[链接](https://example.com)。',
    '',
    '## 小标题',
    '',
    '> 引用一行',
    '',
    '- 列表一',
    '- 列表二',
    '',
    '1. 有序一',
    '',
    '行内 `code` 与图片:',
    '',
    '![配图](writing-desk/files/fig-1.png)',
    '',
    '| 列 A | 列 B |',
    '| --- | --- |',
    '| 一 | 二 |',
    '',
    '```js',
    'console.log(1)',
    '```',
    '',
    '---',
    '',
    '### 三级标题',
    '',
    '结尾段落。',
  ].join('\n')
  for (const t of TEMPLATES) {
    const out = renderInline(article, t.id)
    assert.ok((out.match(/style="/g) ?? []).length >= 15, `${t.id} 内联样式覆盖不足`)
    assert.ok(!out.includes('<style'), `${t.id} 混进了 <style>`)
    assert.ok(!out.includes('class='), `${t.id} 混进了 class`)
    assert.match(out, /<h1 /, `${t.id} 标题没吃到样式`)
    assert.match(out, /<section id="wd"/, `${t.id} 根壳丢了`)
    assert.match(out, /!important/, `${t.id} 没带 !important`)
    assert.match(out, /src="writing-desk\/files\/fig-1\.png"/, `${t.id} 改写了图片相对引用`)
  }
})

test('单发样例:素纸的标题与段落拿到模板字号与墨色', () => {
  const out = renderInline('# 标题\n\n正文', 'plain')
  const h1 = out.match(/<h1 style="([^"]*)"/)
  assert.ok(h1, 'h1 没有内联样式')
  assert.match(h1[1], /font-size: 22px !important/)
  assert.match(h1[1], /font-weight: 700 !important/)
  const p = out.match(/<p style="([^"]*)"/)
  assert.ok(p, '段落没有内联样式')
  assert.match(p[1], /margin: 0 0 1\.3em !important/)
})

test('单发样例:专栏首段吃导语样式,后续段落不吃', () => {
  const out = renderInline('第一段导语。\n\n第二段普通。', 'column')
  const paragraphs = [...out.matchAll(/<p style="([^"]*)"/g)].map(match => match[1])
  assert.equal(paragraphs.length, 2)
  assert.match(paragraphs[0], /font-size: 19px !important/)
  assert.ok(!paragraphs[1].includes('19px'), '第二段不该吃导语样式')
})

test('标题超过三级回落到三级样式,cell 对齐样式并进映射', () => {
  const styles = compileTokens(templateOf('plain').tokens)
  const out = renderArticle('#### 四级标题', styles)
  const h4 = out.match(/<h4 style="([^"]*)"/)
  assert.ok(h4)
  const expected = Object.entries(styles.h3).map(([k, v]) => `${k}: ${v} !important`).join('; ')
  assert.equal(h4[1], expected)
  const table = renderArticle('| 左 | 右 |\n| :- | -: |\n| 一 | 二 |', styles)
  assert.match(table, /text-align: right !important/, '表格右对齐丢了')
})

test('renderPage 产出白底文档:doctype、viewport、无宿主变量、图片地址经 resolveImage 解析', () => {
  const page = renderPage('![配图](images/fig-1.png)\n\n正文', 'plain', {
    resolveImage: src => src.startsWith('writing-desk/') || src.startsWith('images/') ? `__HOST__${src}` : src,
  })
  assert.match(page, /^<!doctype html>/)
  assert.match(page, /background:#ffffff/)
  assert.ok(!page.includes('--dsw-'), '预览文档不该引用宿主 CSS 变量')
  assert.ok(!page.includes('<link'), '预览文档不引外部样式表')
  // 文档自带的唯一 <style> 只干一件事:藏滚动条(本项目的 UI 规矩)
  assert.match(page, /<style>html\{scrollbar-width:none\}/, 'srcdoc 文档内嵌滚动条隐藏')
  assert.match(page, /src="__HOST__images\/fig-1\.png"/)
  // 没给 resolveImage 时相对引用原样保留——投递产物不带宿主地址
  const plain = renderPage('![配图](images/fig-1.png)', 'plain')
  assert.match(plain, /src="images\/fig-1\.png"/)
})

test('阅读视图头只进预览文档:标题/头像/昵称/日期,发布产物永不带', () => {
  const page = renderPage('正文', 'plain', {
    title: '排版呀，交给我吧！', accountName: '烨笙总', dateText: '2026-11-29 17:30',
    avatarUri: 'data:image/jpeg;base64,AAA',
  })
  assert.match(page, />排版呀，交给我吧！<\/h1>/)
  assert.match(page, /id="wd-account" data-account="烨笙总"/)
  assert.match(page, /src="data:image\/jpeg;base64,AAA"/)
  assert.match(page, /2026-11-29 17:30/)
  // 发布形态与无头形态都不带
  assert.ok(!renderInline('正文', 'plain').includes('wd-account'), '发布产物混进了阅读头')
  assert.ok(!renderPage('正文', 'plain').includes('wd-account'), '没给头部信息时不该渲染空头')
  // 标题里的 HTML 要转义
  const escaped = renderPage('x', 'plain', { title: '<b>&', accountName: 'a"b', dateText: '', avatarUri: '' })
  assert.match(escaped, /&lt;b&gt;&amp;<\/h1>/)
  assert.match(escaped, /data-account="a&quot;b"/)
})
