// 贴标签/选风格卡是同一个输入手感(ADR 0030)：决定住在纯函数里，UI 只负责接线。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const DIR = new URL('../client/', import.meta.url)
const read = name => readFileSync(new URL(name, DIR), 'utf8')

test('PickCreateField 用共享纯函数做检索、导航与回车决策', () => {
  const ui = read('ui.jsx')
  assert.match(ui, /import\s*\{[^}]*matchPick[^}]*movePick[^}]*pickCommit[^}]*pickHint[^}]*\}\s*from\s*'\.\/pick-create\.js'/)
  for (const name of ['matchPick(', 'movePick(', 'pickCommit(', 'pickHint(']) assert.ok(ui.includes(name), `ui.jsx 要用 ${name}`)
  assert.ok(ui.includes('role="combobox"') && ui.includes('role="listbox"'), '键盘可达的 combobox/listbox')
})

test('两处入口都换成 PickCreateField，旧的静态下拉与建议按钮不再回来', () => {
  const index = read('index.jsx')
  const style = read('style.jsx')
  assert.ok(index.includes('<PickCreateField'), '灵感标签用输入即检索')
  assert.ok(style.includes('<PickCreateField'), '风格卡也用输入即检索')
  assert.ok(!index.includes('md-tagtips'), '静态建议按钮已退役')
  assert.ok(!style.includes('<select value={styleId}'), '风格卡下拉已退役')
  assert.ok(!style.includes('风格卡名字（可选）'), '两个控件合并成一个')
})
