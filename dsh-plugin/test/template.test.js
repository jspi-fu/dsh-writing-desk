import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEMPLATES, compileTokens, renderArticle, renderInline, renderPage, templateOf } from '../client/template.js'

test('18 套内置主题注册齐全', () => {
  assert.deepEqual(TEMPLATES.map(t => t.id), ['serif', 'handlog', 'data-blueprint', 'eastern-notes', 'clear-guide', 'whitespace-gallery', 'academic-paper', 'aurora-glass', 'bauhaus', 'cyberpunk-neon', 'knowledge-base', 'luxury-gold', 'morandi-forest', 'modern-editorial', 'neo-brutalism', 'receipt', 'sunset-film', 'template'])
  assert.deepEqual(TEMPLATES.map(t => t.name), ['衬线', '手帐拼贴', '数据蓝图', '东方笺谱', '清晰指南', '留白画册', '学术论文', '极光玻璃', '包豪斯', '赛博朋克', '知识库', '黑金奢华', '莫兰迪森林', '编辑部手记', '新粗野主义', '购物小票', '落日胶片', '主题模板'])
  for (const t of TEMPLATES) {
    assert.ok(t.tokens || t.styles, `${t.id} 缺样式定义`)
    assert.equal(t.css, undefined, `${t.id} 还带着裸 CSS`)
    if (t.styles) {
      for (const key of ['root', 'h1', 'h2', 'h3', 'p', 'blockquote', 'ul', 'ol', 'code', 'pre', 'img', 'table', 'hr', 'a', 'strong']) {
        assert.ok(t.styles[key], `${t.id} 缺样式 ${key}`)
      }
    } else {
      for (const key of ['ink', 'inkSecondary', 'inkTertiary', 'inkCaption', 'accent', 'fontFamily']) {
        assert.ok(t.tokens[key], `${t.id} 缺令牌 ${key}`)
      }
    }
  }
})

test('保留的衬线与手帐拼贴令牌仍独立定义', () => {
  const serif = templateOf('serif').tokens
  assert.equal(serif.ink, '#1f2329')
  assert.equal(serif.inkSecondary, '#4e5560')
  assert.equal(serif.inkTertiary, '#86909c')
  assert.equal(serif.inkCaption, '#a9b0b8')
  assert.equal(templateOf('handlog').tokens.ink, '#4a4036')
  assert.equal(templateOf('data-blueprint').styles.root.color, '#203047')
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
  assert.ok(!out.includes('content:'), '伪元素混进了发布产物')
})

test('未知 id 落默认套,空 id 也落默认套', () => {
  assert.equal(templateOf('不存在').id, 'serif')
  assert.equal(templateOf(undefined).id, 'serif')
  assert.equal(templateOf('serif').id, 'serif')
})

test('编译器按内容块产出样式映射:标题层级、段落、引用、列表、代码、表格、图片、分割线', () => {
  const styles = compileTokens(templateOf('serif').tokens)
  for (const key of ['root', 'h1', 'h2', 'h3', 'p', 'blockquote', 'blockquoteP', 'ul', 'li', 'liP', 'code', 'pre', 'preCode', 'img', 'table', 'th', 'td', 'hr', 'a', 'strong']) {
    assert.ok(styles[key], `编译结果缺 ${key}`)
  }
  assert.match(styles.root['font-size'], /16px/)
  assert.match(styles.h1['font-size'], /23px/)
  assert.equal(styles.img['max-width'], '100%')
})

test('renderArticle 输出全内联样式:有 style、每条声明带 !important、没有 <style> 标签', () => {
  const styles = compileTokens(templateOf('serif').tokens)
  const out = renderArticle('# 标题\n\n第一段**粗体**。\n\n> 引用', styles)
  assert.ok((out.match(/style="/g) ?? []).length > 0, '没有任何内联样式')
  assert.ok(out.includes('!important'), '声明没有带 !important')
  assert.ok(!out.includes('<style'), '投递形态不能依赖外部样式表')
  assert.match(out, /<section id="wd" style="/)
})

test('内容元素剥 class 与 id,根壳的 #wd 保留', () => {
  const styles = compileTokens(templateOf('serif').tokens)
  const out = renderArticle('# 标题\n\n段落', styles)
  assert.ok(!out.includes('class='), '正文还带着 class')
  assert.ok(!out.match(/ id="(?!wd)/), '正文还带着非根 id')
})

test('javascript:/data: 链接与图片协议被拒绝,https 与相对引用保留', () => {
  const styles = compileTokens(templateOf('serif').tokens)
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
  const out = renderInline('<script>alert(1)</script><img src=x onerror=alert(1)>', 'serif')
  assert.ok(!out.includes('<script>'))
  assert.ok(!out.includes('<img src=x'))
  assert.match(out, /&lt;script&gt;/)
})

test('所有主题都能渲染混排正文并产出自包含 HTML', () => {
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

test('单发样例:衬线标题与段落拿到模板字号与墨色', () => {
  const out = renderInline('# 标题\n\n正文', 'serif')
  const h1 = out.match(/<h1 style="([^"]*)"/)
  assert.ok(h1, 'h1 没有内联样式')
  assert.match(h1[1], /font-size: 23px !important/)
  assert.match(h1[1], /font-weight: 600 !important/)
  const p = out.match(/<p style="([^"]*)"/)
  assert.ok(p, '段落没有内联样式')
  assert.match(p[1], /margin: 0 0 1\.55em !important/)
})

test('单发样例:衬线正文段落保持相同样式', () => {
  const out = renderInline('第一段正文。\n\n第二段正文。', 'serif')
  const paragraphs = [...out.matchAll(/<p style="([^"]*)"/g)].map(match => match[1])
  assert.equal(paragraphs.length, 2)
  assert.equal(paragraphs[0], paragraphs[1])
})

test('标题超过三级回落到三级样式,cell 对齐样式并进映射', () => {
  const styles = compileTokens(templateOf('serif').tokens)
  const out = renderArticle('#### 四级标题', styles)
  const h4 = out.match(/<h4 style="([^"]*)"/)
  assert.ok(h4)
  const expected = Object.entries(styles.h3).map(([k, v]) => `${k}: ${v} !important`).join('; ')
  assert.equal(h4[1], expected)
  const table = renderArticle('| 左 | 右 |\n| :- | -: |\n| 一 | 二 |', styles)
  assert.match(table, /text-align: right !important/, '表格右对齐丢了')
})

test('renderPage 产出白底文档:doctype、viewport、无宿主变量、图片地址经 resolveImage 解析', () => {
  const page = renderPage('![配图](images/fig-1.png)\n\n正文', 'serif', {
    resolveImage: src => src.startsWith('writing-desk/') || src.startsWith('images/') ? `__HOST__${src}` : src,
  })
  assert.match(page, /^<!doctype html>/)
  assert.match(page, /background:#ffffff/)
  assert.ok(!page.includes('--dsw-'), '预览文档不该引用宿主 CSS 变量')
  assert.ok(!page.includes('<link'), '预览文档不引外部样式表')
  assert.match(page, /<style>html\{scrollbar-width:none\}/, 'srcdoc 文档内嵌滚动条隐藏')
  assert.match(page, /src="__HOST__images\/fig-1\.png"/)
  const serif = renderPage('![配图](images/fig-1.png)', 'serif')
  assert.match(serif, /src="images\/fig-1\.png"/)
})

test('阅读视图头只进预览文档:标题/头像/昵称/日期,发布产物永不带', () => {
  const page = renderPage('正文', 'serif', {
    title: '排版呀，交给我吧！', accountName: '烨笙总', dateText: '2026-11-29 17:30',
    avatarUri: 'data:image/jpeg;base64,AAA',
  })
  assert.match(page, />排版呀，交给我吧！<\/h1>/)
  assert.match(page, /id="wd-account" data-account="烨笙总"/)
  assert.match(page, /src="data:image\/jpeg;base64,AAA"/)
  assert.match(page, /2026-11-29 17:30/)
  assert.ok(!renderInline('正文', 'serif').includes('wd-account'), '发布产物混进了阅读头')
  assert.ok(!renderPage('正文', 'serif').includes('wd-account'), '没给头部信息时不该渲染空头')
  const escaped = renderPage('x', 'serif', { title: '<b>&', accountName: 'a"b', dateText: '', avatarUri: '' })
  assert.match(escaped, /&lt;b&gt;&amp;<\/h1>/)
  assert.match(escaped, /data-account="a&quot;b"/)
})
