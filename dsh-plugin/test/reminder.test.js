import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { buildSeed } from '../src/seed.js'

const jsx = readFileSync(new URL('../client/reminder.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../client/reminder.css', import.meta.url), 'utf8')
const styles = readFileSync(new URL('../client/styles.css', import.meta.url), 'utf8')

test('提醒横幅自带样式：CSS 与横幅一起渲染到 overlay，不依赖主面板的 <style>', () => {
  assert.match(jsx, /import css from '\.\/reminder\.css'/)
  const banner = jsx.slice(jsx.indexOf('function ReminderBanner'), jsx.indexOf('export function mountScheduleReminder'))
  assert.match(banner, /<style>\{css\}<\/style>/)
  assert.match(banner, /className="md-reminder" role="status" aria-live="polite"/)
})

test('styles.css 不再持有提醒横幅样式，避免两处样式源', () => {
  assert.doesNotMatch(styles, /\.md-reminder[\s\S]*?pointer-events:\s*auto/)
})

test('横幅固定左下角,8 秒收敛,稍后与撤销只走本地临时状态', () => {
  const block = css.match(/\.md-reminder\s*\{([^}]*)\}/)?.[1] ?? ''
  assert.match(block, /position:\s*fixed/)
  assert.match(block, /left:\s*16px/)
  assert.match(block, /bottom:\s*16px/)
  assert.match(block, /pointer-events:\s*auto/)
  assert.doesNotMatch(block, /left:\s*50%/)
  assert.match(jsx, /setTimeout\(\(\) => setCollapsed\(true\), 8000\)/)
  assert.match(jsx, /SNOOZE_STORE/)
  assert.match(jsx, /setTimeout\(\(\) => setUndoAck\(null\), 3000\)/)
  assert.match(jsx, /unack_reminder/)
  assert.match(jsx, /const title = alert\?\.capsule\?\.name \|\| alert\?\.item\?\.title/, '新提醒标题不能借用上一条撤销记录')
  assert.doesNotMatch(jsx, /const title = undoAck/)
  assert.match(jsx, /className=\{`md-reminder is-undo/)
  assert.ok(jsx.includes('startProduce({ ...input, targets })'), '去处理直接进入成稿流程并预选排期平台')
  assert.ok(jsx.includes('alert.capsule ? alert.members : [alert.item]'), '排期平台按胶囊成员或单条灵感组输入')
  assert.ok(jsx.includes('alert.capsule ? { capsuleIds: [alert.capsule.id] } : { itemIds: [alert.item.id] }'), '胶囊整组成稿、单条按灵感成稿')
  assert.match(jsx, /className="md-reminder-close"[^>]*onClick=\{ack\}/, '叉号与知道了执行同一确认动作')
})

test('unack_reminder:撤销知道了会清掉已读时间,胶囊成员一起清', () => {
  const state = buildSeed(new Date('2026-11-26T12:00:00+08:00'))
  applyOps(state, [{ op: 'add_capsule', itemIds: ['seed_1', 'seed_2'] }])
  applyOps(state, [{ op: 'ack_reminder', id: 'seed_1' }])
  assert.ok(state.items.find(row => row.id === 'seed_1').remindedAt)
  assert.ok(state.items.find(row => row.id === 'seed_2').remindedAt)
  applyOps(state, [{ op: 'unack_reminder', id: 'seed_1' }])
  assert.equal(state.items.find(row => row.id === 'seed_1').remindedAt, undefined)
  assert.equal(state.items.find(row => row.id === 'seed_2').remindedAt, undefined)
})
