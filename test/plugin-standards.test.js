// 当前版本插件标准的接线防复发：硬依赖按参考项目声明、槽位唯一注册、样式随组件所在渲染树注入。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const client = (name) => readFileSync(new URL('../client/' + name, import.meta.url), 'utf8')

test('右侧栏与提醒所需服务按当前支持方式声明为硬依赖', () => {
  const source = client('index.jsx')
  const inject = /export const inject = \[([^\]]*)\]/.exec(source)?.[1] ?? ''
  assert.ok(inject.includes('sidebarRightTabs'), '与参考项目 StashDock 一致，右侧栏类型服务是当前支持的硬依赖')
  assert.ok(inject.includes('layout'), 'reminder.jsx 在 apply 期取 ctx.layout，必须声明以保证时序')
  const mount = source.slice(source.indexOf('function mountRightSidebarTab'), source.indexOf('function GuideIcon'))
  assert.ok(mount.includes('ctx.sidebarRightTabs.register({'), '直接用注入的服务，不做一次性软探测')
  assert.ok(!mount.includes("ctx.get?.('sidebarRightTabs')"), '不再留软探测兜底')
  assert.ok(!mount.includes('try {'), '不再用 try/catch 吞掉注册失败')
})

test('接驳条只注册当前槽位，样式随组件注入会话输入槽', () => {
  const index = client('index.jsx')
  const mount = index.slice(index.indexOf('function mountInputDock'), index.indexOf('function mountWorkspace'))
  assert.ok(mount.includes("const name = 'conversation.input.dock'"), '注册当前槽位')
  assert.ok(!mount.includes('for (const name of'), '不再循环注册旧槽位造成双实例争抢单例')
  assert.ok(mount.includes("ctx.slots.register({ name, id: 'writing-desk-dock' }, DockRail)"))

  const dock = client('dock.jsx')
  assert.ok(dock.includes("import css from './dock.css'"), 'dock 样式要自己引入')
  assert.ok(dock.includes('<style>{css}</style>'), '样式必须随 DockRail 注入它所在的渲染树')
  assert.ok(dock.includes('data-input-dock-entry="writing-desk"'), '不要再沿用旧槽名属性')

  const styles = client('styles.css')
  assert.ok(!styles.includes('.md-dock {'), 'main 槽样式里的旧 .md-dock 规则应迁走')
  const dockCss = client('dock.css')
  assert.ok(dockCss.includes('.md-dock.is-listening'), 'listening 态样式要保留')
  assert.ok(dockCss.includes('.md-dock.is-armed'), 'armed 态样式要保留')
  assert.ok(!dockCss.includes('.md-dock.is-landed'), 'is-landed 没有任何赋值，是死样式，已删')
  assert.ok(dockCss.includes('prefers-reduced-motion'), '动效要有减少动态效果回退')
})

test('风格页样式随 StyleView 注入，界面上不再有置信度', () => {
  const style = client('style.jsx')
  assert.ok(style.includes("import styleEditorCss from './style-editor.css'"))
  assert.ok(style.includes('<style>{styleEditorCss}</style>'), '样式必须随 StyleView 注入它所在的渲染树')
  assert.ok(!style.includes('confidence'), '置信度是内部排序键，不许再上屏')
  assert.ok(!style.includes('style-evidence.css'), '证据链 UI 已随重设计退役')
})

test('Client locale 与插件展示元数据走 DSH 公共面', () => {
  const index = client('index.jsx')
  const inject = /export const inject = \[([^\]]*)\]/.exec(index)?.[1] ?? ''
  assert.ok(inject.includes('locale'), 'Client 文案必须接入宿主 locale 服务')
  assert.ok(index.includes("ctx.locale.register('writing-desk'"), '插件词典要注册到宿主 locale')
  assert.ok(index.includes("ctx.locale.bind('writing-desk')"), '翻译要读取宿主当前语言')

  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.exports['./icon'], './docs/logo-final/icon-256.png')
  assert.ok(readFileSync(new URL('../docs/logo-final/icon-256.png', import.meta.url)).length <= 256 * 1024, 'DSH 图标不能超过 256 KiB')
  for (const locale of ['zh', 'en']) {
    const dict = JSON.parse(readFileSync(new URL(`../locale/${locale}.json`, import.meta.url), 'utf8'))
    assert.ok(dict.meta.title?.trim(), `${locale} 缺少插件标题`)
    assert.ok(dict.meta.description?.trim(), `${locale} 缺少插件描述`)
  }
})

test('图标名清单对得上：预设与板块的类型图标都在风格图标白名单里', async () => {
  const { STYLE_PRESETS, STYLE_CATEGORY_ICONS } = await import('../src/style-presets.js')
  const source = client('ui.jsx')
  const block = /export const STYLE_ICON_NAMES = \[([\s\S]*?)\]/.exec(source)
  assert.ok(block, 'client/ui.jsx 要导出 STYLE_ICON_NAMES')
  const names = new Set([...block[1].matchAll(/'([^']+)'/g)].map(match => match[1]))
  const map = /const LUCIDE = \{([\s\S]*?)\n\}/.exec(source)
  assert.ok(map, 'client/ui.jsx 要有 LUCIDE 名字映射表')
  const mapped = new Set([...map[1].matchAll(/^\s*'?([\w-]+)'?\s*:/gm)].map(match => match[1]))
  for (const name of names) assert.ok(mapped.has(name), `${name} 在 STYLE_ICON_NAMES 里但 LUCIDE 没有对应组件`)
  for (const row of STYLE_PRESETS) assert.ok(names.has(row.icon), `${row.id} 的图标 ${row.icon} 不在 STYLE_ICON_NAMES 里`)
  for (const [category, icon] of Object.entries(STYLE_CATEGORY_ICONS)) assert.ok(names.has(icon), `板块 ${category} 的兜底图标 ${icon} 不在 STYLE_ICON_NAMES 里`)
})
