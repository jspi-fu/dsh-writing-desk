import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { createTooltipInteraction, tooltipDescriptionIds, tooltipPosition } from '../client/tooltip.js'

const client = new URL('../client/', import.meta.url)
const sourceOf = file => readFileSync(new URL(file, client), 'utf8')

function interaction(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const changes = []
  const state = createTooltipInteraction(target => changes.push(target))
  t.after(() => state.dispose())
  return { changes, state, tick: ms => t.mock.timers.tick(ms) }
}

test('Tooltip hover waits briefly and does not blink across trigger descendants', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('pointer', 'title')
  tick(449)
  assert.deepEqual(changes, [])
  state.enter('pointer', 'title')
  tick(1)
  assert.deepEqual(changes, ['title'])
})

test('Tooltip focus opens immediately and stays after the pointer leaves', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('pointer', 'disabled-reason')
  state.enter('focus', 'disabled-reason', 0)
  tick(0)
  state.leave('pointer', 'disabled-reason')
  tick(1000)
  assert.deepEqual(changes, ['disabled-reason'])
  state.leave('focus', 'disabled-reason')
  tick(140)
  assert.deepEqual(changes, ['disabled-reason', null])
})

test('Tooltip remains hoverable while crossing the gap to its content', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('pointer', 'source')
  tick(450)
  state.leave('pointer', 'source')
  tick(70)
  state.content(true)
  tick(1000)
  assert.deepEqual(changes, ['source'])
  state.content(false)
  tick(140)
  assert.deepEqual(changes, ['source', null])
})

test('Tooltip Escape or click dismisses and does not reopen under unchanged focus', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('focus', 'action', 0)
  state.enter('pointer', 'action')
  tick(450)
  state.dismiss()
  state.enter('pointer', 'action')
  tick(2000)
  assert.deepEqual(changes, ['action', null])
  state.leave('pointer', 'action')
  state.leave('focus', 'action')
  tick(140)
  state.enter('focus', 'action', 0)
  tick(0)
  assert.deepEqual(changes, ['action', null, 'action'])
})

test('Tooltip native interest uses the same dismissible interaction contract', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('interest', 'refresh', 0)
  tick(0)
  state.leave('interest', 'refresh')
  tick(139)
  assert.deepEqual(changes, ['refresh'])
  tick(1)
  assert.deepEqual(changes, ['refresh', null])
})

test('Tooltip switches without a stale delayed hide and can return to focused trigger', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('focus', 'first', 0)
  tick(0)
  state.enter('pointer', 'second')
  tick(450)
  state.leave('pointer', 'second')
  tick(140)
  assert.deepEqual(changes, ['first', 'second', 'first'])
})

test('Tooltip unmount cancels pending opening and closing work', t => {
  const { state, changes, tick } = interaction(t)
  state.enter('pointer', 'source')
  state.dispose()
  tick(1000)
  state.enter('focus', 'source', 0)
  tick(0)
  assert.deepEqual(changes, [])
})

test('Tooltip positioning flips above and below without covering its anchor', () => {
  const bounds = { left: 0, top: 0, right: 1000, bottom: 600 }
  const size = { width: 240, height: 60 }
  const high = tooltipPosition({ left: 400, right: 500, top: 12, bottom: 40 }, size, bounds)
  assert.equal(high.top, 48)
  const low = tooltipPosition({ left: 400, right: 500, top: 560, bottom: 588 }, size, bounds)
  assert.equal(low.top, 492)
})

test('Tooltip long text clamps to narrow and zoomed viewport bounds', () => {
  const bounds = { left: 120, top: 80, right: 440, bottom: 560 }
  for (const anchor of [
    { left: 120, right: 145, top: 100, bottom: 130 },
    { left: 410, right: 440, top: 530, bottom: 550 },
  ]) {
    const size = { width: 304, height: 110 }
    const position = tooltipPosition(anchor, size, bounds)
    assert.ok(position.left >= bounds.left + 8)
    assert.ok(position.left + size.width <= bounds.right - 8)
    assert.ok(position.top >= bounds.top + 8)
    assert.ok(position.top + size.height <= bounds.bottom - 8)
    assert.ok(position.maxHeight > 0)
  }
})

test('Tooltip descriptions preserve authored IDs without repeating accessible names', () => {
  assert.equal(tooltipDescriptionIds('help', 'tooltip-1', '刷新连接状态', '刷新连接状态'), 'help')
  assert.equal(tooltipDescriptionIds('help tooltip-1', 'tooltip-1', ' 发布 ', '发布'), 'help')
  assert.equal(tooltipDescriptionIds('help', 'tooltip-1', '发布', '先写正文再发布'), 'help tooltip-1')
  assert.equal(tooltipDescriptionIds('help tooltip-1', 'tooltip-1', '发布', '先写正文再发布'), 'help tooltip-1')
  assert.equal(tooltipDescriptionIds('tooltip-1', 'tooltip-1', '发布', '发布'), '')
})

test('Tag filter selection fills its row without a checkmark or redundant tooltip', () => {
  const wall = sourceOf('wall.jsx')
  const tagFilter = wall.slice(wall.indexOf('function TagFilter'), wall.indexOf('function SelectionBar'))
  const capsule = sourceOf('capsule.jsx')
  const card = sourceOf('card.jsx')
  const workEditor = sourceOf('work-editor.jsx')
  const styles = sourceOf('styles.css')
  assert.match(tagFilter, /md-tagrow \$\{tag \? '' : 'is-on'\}/)
  assert.match(tagFilter, /md-tagrow \$\{tag === option\.tag \? 'is-on' : ''\}/)
  assert.doesNotMatch(tagFilter, /<Icon name="check"/)
  assert.doesNotMatch(tagFilter, /data-tooltip=\{t\('按标签筛选'\)\}/)
  assert.doesNotMatch(capsule, /data-tooltip=\{t\('成稿'\)\}/)
  assert.doesNotMatch(card, /data-tooltip=\{t\('成稿'\)\}/)
  assert.doesNotMatch(workEditor, /data-tooltip=\{t\('保存'\)\}/)
  assert.match(styles, /\.md-root \.md-tagrow\.is-on[^\{]*\{ background: var\(--active\); \}/)
  assert.match(styles, /\.md-root \.md-tagrow\.is-on \.md-tagrow-main \{ color: var\(--ink\); background: transparent;/)
})

test('Tooltip is owned by Desk and Reminder, uses host React, and isolates Escape', () => {
  assert.match(sourceOf('index.jsx'), /<TooltipLayer scopeRef=\{rootRef\}/)
  assert.match(sourceOf('reminder.jsx'), /<TooltipLayer scopeRef=\{scopeRef\}/)
  const ui = sourceOf('ui.jsx')
  assert.match(ui, /useEscapeLayer\(event => \{ event\.preventDefault\(\); controller\.current\?\.dismiss\(\) \}, open\)/)
  assert.match(ui, /event\.stopImmediatePropagation\(\)\s+layer\(event\)/)
  assert.match(ui, /aria-label=\{label\} data-tooltip=/)
  const controller = sourceOf('tooltip.js')
  assert.match(controller, /root\.querySelectorAll\('\[data-tooltip\]'\)/)
  assert.match(controller, /observer\.disconnect\(\)/)
  assert.match(controller, /removeEventListener\(event, handler, true\)/)
  assert.match(controller, /setAttribute\('popover', 'hint'\)/)
  assert.match(controller, /'interestForElement' in win\.HTMLButtonElement\.prototype/)
  assert.doesNotMatch(controller, /(?:document|doc)\.(?:body|querySelector|querySelectorAll)/)
})

test('Tooltip migration keeps iframe names and component title props, not native title bubbles', () => {
  for (const file of readdirSync(client).filter(file => file.endsWith('.jsx'))) {
    const lines = sourceOf(file).split('\n')
    for (const [index, line] of lines.entries()) {
      if (!/(?<![\w-])title=/.test(line)) continue
      assert.match(line, /<Dialog\b|<ConfirmAction\b|<DeleteWorkDialog\b|<iframe\b|title=\{draft\.title\} accountName|id="(?:ideas|taxonomy|styles)" title=/, `${file}:${index + 1} still has a native title tooltip`)
    }
  }
  assert.equal((sourceOf('work-editor.jsx').match(/<iframe[^>]*\btitle=/g) ?? []).length, 2)
})

test('Tooltip disabled reasons remain keyboard reachable and cannot dispatch actions', () => {
  const editor = sourceOf('work-editor.jsx')
  assert.match(editor, /aria-pressed=\{picks\.includes\(target\.id\)\} aria-disabled=\{disabled \|\| undefined\}/)
  assert.match(editor, /onClick=\{\(\) => \{ if \(!disabled\) toggle\(target\.id\) \}\}/)
  assert.match(editor, /onClick=\{\(\) => \{ if \(publishable\) onPublish\(\) \}\} aria-disabled=\{!publishable\}/)
  assert.match(sourceOf('content.jsx'), /data-tooltip=\{workTooltip\(work\)\}/)
  assert.match(sourceOf('schedule.jsx'), /fmtFullTime\(item\.scheduledAt\)/)
  assert.match(sourceOf('card.jsx'), /actionLabel\}：\$\{url \|\| label/)
})

test('Tooltip uses paper theme tokens and refresh motion is opt-in only', () => {
  const css = sourceOf('tooltip.css')
  assert.match(css, /background: var\(--dsw-alias-bg-layer-2/)
  assert.match(css, /color: var\(--dsw-alias-label-primary\)/)
  assert.match(css, /border-radius: var\(--dsw-radius-sm, 8px\)/)
  assert.match(css, /overflow-wrap: anywhere/)
  assert.doesNotMatch(css, /backdrop-filter|rgba?\(|#[\da-fA-F]{3,8}\b/)
  const styles = sourceOf('styles.css')
  assert.match(styles, /\.md-bridge-refresh\.is-refreshing > svg \{ animation: none; \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.md-bridge-refresh\.is-refreshing > svg \{ animation: md-bridge-refresh-spin 600ms linear infinite; \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*\.md-bridge-refresh\.is-refreshing > svg \{ animation: none; transform: none; \}/)
})
