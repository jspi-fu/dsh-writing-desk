import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import React from 'react'
import { applyOps } from '../src/ops.js'

const require = createRequire(import.meta.url)
const compiled = await build({
  stdin: {
    contents: [
      "export { WorkEditor } from './work-editor.jsx'",
      "export { StyleView, StyleCard, StyleCover, StyleSourceDialog, PlatformBindingDialog } from './style.jsx'",
      "export { getDesk, setDesk } from './desk.js'",
    ].join('\n'),
    resolveDir: fileURLToPath(new URL('../client/', import.meta.url)),
    loader: 'jsx',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom'],
  loader: { '.css': 'text', '.png': 'dataurl' },
  write: false,
  logLevel: 'silent',
})

function harness(t) {
  const frames = new Map()
  let active
  const slot = initialize => {
    const index = active.index++
    if (!Object.hasOwn(active.slots, index)) active.slots[index] = initialize()
    return [active.slots, index]
  }
  t.mock.method(React, 'useState', initial => {
    const [slots, index] = slot(() => typeof initial === 'function' ? initial() : initial)
    return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
  })
  t.mock.method(React, 'useRef', initial => {
    const [slots, index] = slot(() => ({ current: initial }))
    return slots[index]
  })
  t.mock.method(React, 'useReducer', (reduce, initial) => {
    const [slots, index] = slot(() => initial)
    return [slots[index], action => { slots[index] = reduce(slots[index], action) }]
  })
  t.mock.method(React, 'useMemo', compute => compute())
  t.mock.method(React, 'useEffect', () => {})
  t.mock.method(React, 'useLayoutEffect', () => {})
  t.mock.method(React, 'useSyncExternalStore', (_subscribe, snapshot) => snapshot())
  const module = { exports: {} }
  runInNewContext(compiled.outputFiles[0].text, {
    module, exports: module.exports, require,
    navigator: { userAgent: '', platform: '', language: 'zh-CN' },
    window: {}, setTimeout, clearTimeout, AbortController, Response,
    fetch: (...args) => globalThis.fetch(...args),
  })
  const render = (type, props = {}, key = type.name) => {
    if (!frames.has(key)) frames.set(key, { slots: [], index: 0 })
    active = frames.get(key)
    active.index = 0
    return type(props)
  }
  const editor = () => {
    let element = render(module.exports.WorkEditor)
    let path = 'editor'
    while (typeof element?.type === 'function') {
      path += `/${element.key ?? element.type.name}`
      element = render(element.type, element.props, path)
    }
    return element
  }
  return { ...module.exports, render, editor }
}

function find(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (predicate(node)) return node
  for (const child of React.Children.toArray(node.props?.children)) {
    const found = find(child, predicate)
    if (found) return found
  }
  return null
}

const component = (node, name) => find(node, row => row.type?.name === name)
const textOf = node => typeof node === 'string' || typeof node === 'number' ? String(node) : React.Children.toArray(node?.props?.children).map(textOf).join('')
const button = (node, text) => find(node, row => row.type === 'button' && textOf(row) === text)
const work = () => ({
  id: 'component-work', current: { title: '通用稿', article: '通用正文', rev: 1, contentRev: 1 },
  variants: { zhihu: { current: {
    title: '知乎稿', article: '知乎正文', rev: 3, contentRev: 2,
    intent: { purpose: '只讨论细节', status: 'confirmed' },
    review: { contentRev: 2, findings: [{ severity: 'P1', quote: '知乎正文', suggestion: '补判断' }] },
  } } }, publication: { status: 'draft' },
})

test('切稿重挂编辑区不会丢失本作品在途投递和提交锁', async t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  let tree = h.editor()
  component(tree, 'WorkHead').props.onPublish()
  tree = h.editor()
  const original = component(tree, 'PublishDialog')
  original.props.setProgress([{ platform: 'zhihu', status: 'unconfirmed', operationId: null }])
  original.props.setBusy(true)
  original.props.onClose()
  tree = h.editor()
  await component(tree, 'DraftBar').props.onChange('zhihu')
  tree = h.editor()
  component(tree, 'WorkHead').props.onPublish()
  tree = h.editor()
  const reopened = component(tree, 'PublishDialog')
  assert.equal(reopened.props.draftId, 'zhihu')
  assert.equal(reopened.props.busy, true)
  assert.equal(reopened.props.progress.length, 1)
  assert.equal(reopened.props.progress[0].status, 'unconfirmed')
})

test('切稿后的意图和报告入口来自所选稿件，不混入人工保存字段', async t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  await component(h.editor(), 'DraftBar').props.onChange('zhihu')
  const tree = h.editor()
  const info = component(tree, 'ArticleInfo')
  const rendered = h.render(info.type, info.props)
  assert.ok(button(rendered, '意图单'))
  assert.ok(button(rendered, '1 条审读发现'))
  assert.equal(info.props.draft.intent, undefined)
  assert.equal(info.props.draft.review, undefined)
  info.props.onIntent()
  const dialog = component(h.editor(), 'IntentDialog')
  assert.equal(dialog.props.intent.purpose, '只讨论细节')
})

test('删除平台稿可打开真实确认组件而不会抛未定义错误', async t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  await component(h.editor(), 'DraftBar').props.onChange('zhihu')
  component(h.editor(), 'DraftBar').props.onDelete()
  const confirmation = component(h.editor(), 'ConfirmAction')
  assert.equal(confirmation.props.title, '删除平台稿')
  assert.match(confirmation.props.message, /发布记录会保留/)
})

test('通用稿为空但已有平台正文时，仍能进入按目标选稿发布', t => {
  const h = harness(t)
  const source = work()
  source.current.article = ''
  h.setDesk({ workId: source.id, state: { works: [source] }, settings: {} })
  assert.equal(component(h.editor(), 'WorkHead').props.publishable, true)
})

test('未改动直接发布只发送已保存稿件，不把编辑器显示默认值冒充保存快照', async t => {
  const h = harness(t)
  const source = work()
  const state = { items: [], capsules: [], works: [source] }
  h.setDesk({ workId: source.id, state, settings: {} })
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/writing-desk/work/dispatch')
    sent.push(JSON.parse(options.body))
    return Response.json({ operationId: 'confirmed-dispatch', platforms: ['juejin'], state })
  })
  component(h.editor(), 'WorkHead').props.onPublish()
  const dialog = component(h.editor(), 'PublishDialog')
  let tree = h.render(dialog.type, dialog.props)
  const target = find(tree, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row).startsWith('掘金'))
  target.props.onClick()
  tree = h.render(dialog.type, dialog.props)
  await button(tree, '发布').props.onClick()
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].snapshot, { ...source.current, draftId: 'general' })
})

test('风格候选接受和不要按钮走真实操作，默认不切换当前风格', async t => {
  const h = harness(t)
  const state = { items: [], works: [], styles: [{ id: 'active', name: '生效', summary: '原样' }], skills: [], activeStyleId: 'active', styleProposals: {
    active: { styleId: 'active', fields: { summary: '接受后摘要' } },
    unused: { fields: { name: '不接受的新风格', summary: '丢弃' } },
  } }
  h.setDesk({ state })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const ops = JSON.parse(options.body).ops
    calls.push(ops)
    return Response.json({ ...applyOps(state, ops), state })
  })
  const band = component(h.render(h.StyleView), 'StyleProposalBand')
  const rows = React.Children.toArray(h.render(band.type, band.props).props.children)[1].props.children
  const accepted = button(rows[0], '接受')
  const rejected = button(rows[1], '不要')
  await accepted.props.onClick()
  await rejected.props.onClick()
  assert.equal(JSON.stringify(calls), JSON.stringify([[{ op: 'accept_style_proposal', id: 'active' }], [{ op: 'delete_style_proposal', id: 'unused' }]]))
  assert.equal(h.getDesk().state.activeStyleId, 'active')
  assert.equal(h.getDesk().state.styles[0].summary, '接受后摘要')
  assert.equal(Object.keys(h.getDesk().state.styleProposals).length, 0)
  assert.equal(h.getDesk().state.styles.length, 1)
})

test('文风卡只保留名字、平台摘要与试音句，默认卡不再提供设为默认按钮', t => {
  const h = harness(t)
  const style = {
    id: 'preset_deep_story', name: '深度叙事', summary: '不该出现在卡面的摘要', platforms: ['weixin', 'zhihu'],
    samples: ['先讲一个具体的场景。'], preset: true,
  }
  const entries = [
    { id: 'weixin', name: '公众号', kind: 'platform', icon: '' },
    { id: 'zhihu', name: '知乎', kind: 'platform', icon: '' },
  ]
  const tree = h.render(h.StyleCard, { style, active: true, entries, onEdit() {} })
  const text = textOf(tree)
  assert.doesNotMatch(text, /设为默认/)
  assert.match(text, /默认/)
  assert.match(text, /公众号、知乎/)
  assert.doesNotMatch(text, /不该出现在卡面的摘要/)
  assert.match(text, /先讲一个具体的场景。/)
})

test('Hero 只有一枚更换入口，写明默认文风职责与负责平台', t => {
  const h = harness(t)
  const active = { id: 'preset_deep_story', name: '深度叙事', platforms: ['weixin', 'zhihu'], samples: ['先讲一个具体的场景。'] }
  const entries = [
    { id: 'weixin', name: '公众号', kind: 'platform', icon: '', connected: true },
    { id: 'zhihu', name: '知乎', kind: 'platform', icon: '', connected: true },
  ]
  const tree = h.render(h.StyleCover, {
    active, entries, rulesCount: 0, proposedCount: 0,
    onBindings() {}, onDistill() {}, onRules() {}, onChange() {},
  })
  const text = textOf(tree)
  assert.equal((text.match(/更换/g) ?? []).length, 1)
  assert.match(text, /通用稿与未绑定平台使用它/)
  assert.match(text, /同时负责：公众号、知乎/)
  assert.ok(button(tree, '提炼文风'))
  assert.equal(button(tree, '贴内容'), null)
  assert.equal(button(tree, '贴链接'), null)
  assert.equal(button(tree, '从作品提炼'), null)
})

test('文风编辑弹窗的平台区只读，并跳去绑定管理定位本行', t => {
  const h = harness(t)
  const style = {
    id: 'preset_deep_story', name: '深度叙事', icon: 'pen', color: 'tone-0', preset: true,
    platforms: ['weixin'], summary: '整体', tone: '', sentences: '', opening: '', structure: '', logic: '', story: '', flow: '',
    words: [], avoid: [], samples: [], prose: [],
  }
  const calls = []
  const tree = h.render(h.StyleSourceDialog, {
    style, targets: null, siteIcons: {}, knownSites: [], onBindings: id => calls.push(id), onClose() {},
  })
  assert.ok(find(tree, row => row.type?.name === 'PlatformPill' && row.props.entry.name === '公众号'))
  assert.equal(find(tree, row => row.props?.role === 'checkbox'), null)
  const link = button(tree, '去调整平台绑定')
  assert.ok(link)
  link.props.onClick()
  assert.deepEqual(calls, ['preset_deep_story'])
  assert.equal(button(tree, '取消'), null)
})

test('绑定管理显示离线站点并允许解绑，搜索显示命中数', t => {
  const h = harness(t)
  const style = {
    id: 'preset_deep_story', name: '深度叙事', platforms: ['weixin', 'site_old'], samples: [],
    summary: '', tone: '', sentences: '', opening: '', structure: '', logic: '', story: '', flow: '', words: [], avoid: [],
  }
  const knownSites = [{ id: 'site_old', name: '旧站' }, { id: 'site_new', name: '新站' }]
  const props = {
    styles: [style], active: style, targets: { cms: [] }, siteIcons: {}, knownSites, focusId: '', onClose() {},
  }
  const renderDialog = () => h.render(h.PlatformBindingDialog, props)
  let tree = renderDialog()
  assert.match(textOf(tree), /旧站/)
  assert.match(textOf(tree), /已失效/)
  const chip = find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '旧站 · 已失效')
  assert.ok(chip)
  chip.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: null, clientX: 0, clientY: 0 })
  assert.ok(h.getDesk().menu.items.some(item => item.label === '从《深度叙事》解除'))
  const input = find(tree, row => row.type === 'input')
  input.props.onChange({ target: { value: '旧' } })
  tree = renderDialog()
  assert.match(textOf(tree), /1 个匹配/)
  assert.ok(find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '旧站 · 已失效'))
})
