import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const DIR = new URL('../client/', import.meta.url)
const read = name => readFileSync(new URL(name, DIR), 'utf8')

test('插件同时注册主区与右侧栏两个挂载点', () => {
  const index = read('index.jsx')
  assert.match(index, /ctx\.slots\.inject\('main'/)
  assert.match(index, /sidebarRightTabs\.register/)
  assert.match(index, /name: 'sidebar\.right\.pane\.tab'/)
})

test('导航把「内容」改名为「作品」，英文词条同步', () => {
  const index = read('index.jsx')
  assert.match(index, /\{ id: 'content', label: '作品', navKey: '作品（导航）' \}/)
  assert.doesNotMatch(index, /label: '内容'/)
  const core = read('en/core.js')
  assert.match(core, /'作品（导航）': 'Works'/)
  assert.doesNotMatch(core, /'内容（导航）'/)
})

test('排期表单就地展开三个时段，平台走标准 ID 并随 schedule_item 保存', () => {
  const form = read('schedule-form.jsx')
  assert.match(form, /t\('今晚 20:00'\)/)
  assert.match(form, /t\('明早 09:00'\)/)
  assert.match(form, /t\('自定义'\)/)
  assert.match(form, /produceTargetOptions\(\)\.filter\(row => !row\.general\)/)
  assert.match(form, /t\('打算发去哪'\)/)
  assert.match(form, /<option value="">\{t\('不指定'\)\}<\/option>/)
  assert.match(form, /op: 'schedule_item', id: item\.id, scheduledAt: date\.toISOString\(\), reminder: true, platform: platform \|\| null/)
  assert.match(form, /targets\.find\(row => row\.id === item\.platform\)/)
})

test('排期焦点卡不显示「下一条」「SCHEDULE」，平台显示适配器中文名', () => {
  const schedule = read('schedule.jsx')
  const focus = schedule.slice(schedule.indexOf('function ScheduleFocus'), schedule.indexOf('function Rail'))
  const head = focus.slice(focus.indexOf('md-schedule-focus-head'), focus.indexOf('md-schedule-focus-relative'))
  assert.doesNotMatch(head, /下一条/)
  assert.doesNotMatch(focus, /SCHEDULE/)
  assert.doesNotMatch(focus, /md-schedule-focus-edition/)
  assert.match(focus, /BRIDGE_ADAPTERS\[focus\.item\.platform\] \?\? focus\.item\.platform/)
})

test('多选浮条保留计数/成稿/合成胶囊/取消与危险删除，不再重复会话入口', () => {
  const wall = read('wall.jsx')
  const bar = wall.slice(wall.indexOf('function SelectionBar'), wall.indexOf('export function Wall'))
  assert.match(bar, /md-selectbar-btn md-selectbar-count/)
  assert.match(bar, /onClick=\{toggleAll\}/)
  assert.match(bar, /aria-pressed=\{allPicked\}/)
  assert.match(bar, /t\('成稿'\)/)
  assert.match(bar, /t\('合成胶囊'\)/)
  assert.match(bar, /aria-label=\{t\('取消'\)\}/)
  assert.match(bar, /t\('删除 \{n\} 项', \{ n: count \}\)/)
  assert.doesNotMatch(bar, /添加到当前会话/)
  assert.doesNotMatch(bar, /复制给 AI/)
})

test('单卡与胶囊 caret 同步新文案，胶囊保留添加灵感', () => {
  for (const name of ['card.jsx', 'capsule.jsx']) {
    const source = read(name)
    assert.match(source, /t\('放进当前对话'\)/)
    assert.match(source, /t\('复制素材文本'\)/)
    assert.doesNotMatch(source, /添加到当前会话/)
    assert.doesNotMatch(source, /复制给 AI/)
  }
  assert.match(read('capsule.jsx'), /t\('添加灵感'\)/)
})

test('灵感编辑弹层去掉重复取消：编辑态先保存再成稿，新建态成稿与收下', () => {
  const index = read('index.jsx')
  const capture = index.slice(index.indexOf('function CaptureDialog'), index.indexOf('function UpdateBadge'))
  assert.doesNotMatch(capture, /t\('取消'\)/)
  assert.match(capture, /const produce = async \(\) => \{/)
  assert.match(capture, /if \(dirty && !\(await persist\(\)\)\) return/)
  assert.match(capture, /await startProduce\(\{ itemIds: \[editing\.id\] \}\)/)
  assert.match(capture, /const saved = await persist\(\)/)
  assert.match(capture, /t\('成稿'\)/)
  assert.match(capture, /t\('收下'\)/)
  assert.match(capture, /t\('保存'\)/)
  assert.match(capture, /t\('排期设置'\)/)
  assert.match(capture, /<ScheduleBox item=\{editing\} \/>/)
})

test('非确认型 FormDialog 不再重复底部取消', () => {
  const ui = read('ui.jsx')
  const formDialog = ui.slice(ui.indexOf('export function FormDialog'), ui.indexOf('export function Toast'))
  assert.doesNotMatch(formDialog, /t\('取消'\)/)
  assert.match(formDialog, /dialog\.submitLabel \?\? t\('保存'\)/)
})

test('提醒「去处理」保持直通 startProduce 并预选排期平台', () => {
  const reminder = read('reminder.jsx')
  assert.ok(reminder.includes('startProduce({ ...input, targets })'))
  assert.ok(!reminder.includes('createWork('))
})
