// 模板渲染的边界：作用域只落在 #wd 里，投递形态必须是自包含 HTML。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEMPLATES, renderBody, renderInline, templateOf } from '../client/template.js'

test('六套模板 id 唯一，名称与 CSS 都不为空', () => {
  assert.equal(TEMPLATES.length, 6)
  assert.equal(new Set(TEMPLATES.map(t => t.id)).size, 6)
  for (const t of TEMPLATES) {
    assert.ok(t.name, `${t.id} 缺少中文名`)
    assert.ok(t.css.includes('#wd'), `${t.id} 的 CSS 没有以 #wd 为根`)
  }
})

test('未知 id 落默认套，空 id 也落默认套', () => {
  assert.equal(templateOf('不存在').id, 'plain')
  assert.equal(templateOf(undefined).id, 'plain')
  assert.equal(templateOf('serif').id, 'serif')
})

test('renderBody 的 html 带 #wd 外壳，css 是该套完整 CSS', () => {
  const { html, css } = renderBody('# 标题\n\n正文', 'magazine')
  assert.match(html, /<section id="wd">/)
  assert.match(html, /<h1>标题<\/h1>/)
  assert.equal(css, templateOf('magazine').css)
})

test('每套模板的每条非注释 CSS 行都以 #wd 为根，防止样式漏到宿主界面', () => {
  for (const t of TEMPLATES) {
    const lines = t.css.split('\n').filter(line => line.trim() && !line.trim().startsWith('/*'))
    assert.ok(lines.length > 0, `${t.id} 没有 CSS`)
    assert.ok(lines.length <= 40, `${t.id} 的 CSS 超过 40 行`)
    for (const line of lines) {
      assert.match(line, /^#wd[\s{,.:#[>]/, `${t.id} 的这行没有 #wd 前缀：${line}`)
    }
  }
})

test('每套模板都给图片统一约束，且不改写相对 src', () => {
  for (const t of TEMPLATES) {
    assert.match(t.css, /#wd img \{[^}]*max-width: 100%; height: auto; display: block;/, `${t.id} 缺图片约束`)
  }
  const { html } = renderBody('![配图](writing-desk/files/a.png)', 'plain')
  assert.match(html, /<img src="writing-desk\/files\/a\.png"/)
})

test('原始 HTML 被转义，模型写回不能往宿主注入脚本或事件属性', () => {
  const { html } = renderBody('<script>alert(1)</script><img src=x onerror=alert(1)>', 'plain')
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img src=x'))
  assert.match(html, /&lt;script&gt;/)
})

test('renderInline 输出自包含 HTML：有内联 style，没有 <style> 标签', () => {
  const out = renderInline('# 标题\n\n第一段**粗体**。\n\n> 引用', 'note')
  assert.ok((out.match(/style="/g) ?? []).length > 0, '没有任何内联样式')
  assert.ok(!out.includes('<style'), '投递形态不能依赖外部样式表')
  assert.match(out, /<section id="wd"/)
  assert.match(out, /font-family/)
})
