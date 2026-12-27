import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import React from 'react'
import { applyOps } from '../src/ops.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'

const require = createRequire(import.meta.url)
const allTargets = () => ({ platforms: Object.keys(BRIDGE_ADAPTERS).map(id => ({ id, name: BRIDGE_ADAPTERS[id], authenticated: true })), cms: [], hidden: [] })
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
  variants: {
    weixin: { current: { title: '公众号稿', article: '公众号正文', rev: 2, contentRev: 1 } },
    zhihu: { current: {
      title: '知乎稿', article: '知乎正文', rev: 3, contentRev: 2,
      intent: { purpose: '只讨论细节', status: 'confirmed' },
      review: { contentRev: 2, findings: [{ severity: 'P1', quote: '知乎正文', suggestion: '补判断' }] },
    } },
  }, publication: { status: 'draft' },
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

test('顶栏保留返回、保存、稿件下拉、来源、删除、交给会话与发布', t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  const head = component(h.editor(), 'WorkHead')
  const tree = h.render(head.type, head.props)
  assert.ok(find(tree, row => row.props?.label === '返回'))
  assert.ok(button(tree, '已保存'))
  assert.ok(button(tree, '交给会话'))
  assert.ok(button(tree, '发布'))
  assert.ok(find(tree, row => row.type?.name === 'DraftBar'))
  assert.ok(find(tree, row => row.props?.label === '来源'))
  assert.ok(find(tree, row => row.props?.label === '删除作品'))
  assert.equal(find(tree, row => row.props?.['className']?.includes('md-work-editor-theme')), null)
})

test('模板只出现在公众号稿顶栏，设备切换只出现在公众号稿预览', async t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  const general = component(h.editor(), 'PreviewPane')
  assert.equal(general.props.neutral, true)
  assert.equal(general.props.weixin, false)
  let tree = h.render(general.type, general.props)
  assert.equal(find(tree, row => row.props?.['className']?.includes('md-work-editor-theme')), null)
  assert.equal(find(tree, row => row.props?.['aria-label'] === '手机'), null)
  let head = h.render(component(h.editor(), 'WorkHead').type, component(h.editor(), 'WorkHead').props)
  assert.equal(find(head, row => row.props?.['className']?.includes('md-work-editor-theme')), null)
  await component(h.editor(), 'DraftBar').props.onChange('weixin')
  head = h.render(component(h.editor(), 'WorkHead').type, component(h.editor(), 'WorkHead').props)
  assert.ok(find(head, row => row.props?.['className']?.includes('md-work-editor-theme')))
  const weixin = component(h.editor(), 'PreviewPane')
  assert.equal(weixin.props.neutral, false)
  assert.equal(weixin.props.weixin, true)
  tree = h.render(weixin.type, weixin.props)
  assert.equal(find(tree, row => row.props?.['className']?.includes('md-work-editor-theme')), null)
  assert.ok(find(tree, row => row.props?.['aria-label'] === '手机'))
})

test('稿件下拉列出当前稿与文风名，菜单里可新建平台稿和多平台改写', t => {
  const h = harness(t)
  h.setDesk({
    workId: 'component-work', settings: {},
    state: {
      works: [work()], activeStyleId: 'default',
      styles: [
        { id: 'default', name: '默认文风卡' },
        { id: 'wx', name: '公众号文风', platforms: ['weixin'] },
        { id: 'zh', name: '知乎文风', platforms: ['zhihu'] },
      ],
    },
  })
  const bar = component(h.editor(), 'DraftBar')
  const tree = h.render(bar.type, { ...bar.props, draftId: 'zhihu' })
  assert.ok(find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '选择稿件'))
  assert.match(textOf(tree), /知乎稿/)
  assert.match(textOf(tree), /知乎文风/)
  assert.ok(find(tree, row => row.props?.className?.includes('md-work-draft-dot is-on')))
  assert.equal(button(tree, '按平台改写'), null)
  assert.equal(button(tree, '新建平台稿'), null)
})

test('按平台改写面板标绑定文风与将重写现有稿，主按钮随选择变化', async t => {
  const h = harness(t)
  h.setDesk({
    workId: 'component-work', settings: {},
    dispatchTargets: allTargets(),
    state: {
      works: [work()], activeStyleId: 'default',
      styles: [{ id: 'default', name: '默认文风卡' }, { id: 'wx', name: '公众号文风', platforms: ['weixin'] }],
    },
  })
  component(h.editor(), 'DraftBar').props.onRewriteTargets()
  const dialog = component(h.editor(), 'RewriteTargetsDialog')
  let tree = h.render(dialog.type, dialog.props)
  assert.match(textOf(tree), /公众号文风/)
  const existing = find(tree, row => row.type === 'button' && row.props?.className?.includes('md-work-rewrite-target') && textOf(row).includes('知乎'))
  assert.match(textOf(existing), /将重写现有稿/)
  const fresh = find(tree, row => row.type === 'button' && row.props?.className?.includes('md-work-rewrite-target') && textOf(row).includes('掘金'))
  assert.match(textOf(fresh), /新建稿/)
  fresh.props.onClick()
  tree = h.render(dialog.type, dialog.props)
  const calls = []
  const submitted = h.render(dialog.type, { ...dialog.props, onStart: async ids => calls.push(ids) })
  await button(submitted, '改写 3 份平台稿').props.onClick()
  assert.equal(calls.length, 1)
  assert.deepEqual([...calls[0]].sort(), ['juejin', 'weixin', 'zhihu'])
})

test('封面无图也能打开弹窗并只保存封面文案', t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  component(h.editor(), 'ArticleInfo').props.onCoverOpen()
  const dialog = component(h.editor(), 'CoverDialog')
  const calls = []
  const props = { ...dialog.props, onCommit: value => calls.push(value) }
  let tree = h.render(dialog.type, props)
  find(tree, row => row.type === 'input').props.onChange({ target: { value: '只存文案' } })
  tree = h.render(dialog.type, props)
  const done = button(tree, '确定')
  assert.equal(done.props.disabled, undefined)
  done.props.onClick()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].src, '')
  assert.equal(calls[0].text, '只存文案')
  assert.equal(calls[0].crops, null)
})

test('来源更新与文风变更各带内联改写动作', async t => {
  const h = harness(t)
  const source = work()
  source.current.contentRev = 5
  source.variants.zhihu.source = { draftId: 'general', contentRev: 4 }
  source.variants.zhihu.style = { id: 'old', name: '旧文风' }
  h.setDesk({
    workId: 'component-work', settings: {},
    state: {
      works: [source], activeStyleId: 'default',
      styles: [{ id: 'default', name: '默认文风卡' }, { id: 'zh', name: '新文风', platforms: ['zhihu'] }],
    },
  })
  await component(h.editor(), 'DraftBar').props.onChange('zhihu')
  const notices = component(h.editor(), 'DraftNotices')
  const tree = h.render(notices.type, notices.props)
  assert.match(textOf(tree), /来源「通用稿」已更新/)
  assert.match(textOf(tree), /平台文风已改为《新文风》/)
  assert.ok(button(tree, '按最新来源改写'))
  assert.ok(button(tree, '按新文风改写'))
})

test('底栏按平台硬限制显示正文标题话题图片预算', t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  const foot = component(h.editor(), 'WorkFoot')
  const tree = h.render(foot.type, {
    ...foot.props,
    draft: {
      title: '标题', article: '正文', tags: ['a', 'b'],
      cover: { src: '/writing-desk/files/cover.png' },
      images: [{ src: '/writing-desk/files/one.png' }],
    },
    limits: { titleMax: 20, bodyMax: 1000, tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [2.35, 1] },
  })
  const text = textOf(tree)
  assert.match(text, new RegExp('正文 2/1000'))
  assert.match(text, new RegExp('标题 2/20'))
  assert.match(text, new RegExp('话题 2/10'))
  assert.match(text, new RegExp('图片 2/18'))
  assert.match(text, new RegExp('封面 2.35:1、1:1'))
})

test('审读固定入口与空态、意图弹窗都有会话动作', t => {
  const h = harness(t)
  h.setDesk({ workId: 'component-work', state: { works: [work()] }, settings: {} })
  const info = component(h.editor(), 'ArticleInfo')
  assert.ok(button(h.render(info.type, info.props), '审读'))
  info.props.onReview()
  const review = component(h.editor(), 'ReviewDialog')
  const reviewTree = h.render(review.type, review.props)
  assert.match(textOf(reviewTree), /还没有审读报告/)
  assert.ok(button(reviewTree, '去会话审读'))
  info.props.onIntent()
  const intent = component(h.editor(), 'IntentDialog')
  assert.ok(button(h.render(intent.type, intent.props), '在会话里改意图'))
})

test('交给会话只列当前稿最近三个会话与新对话', t => {
  const h = harness(t)
  const source = work()
  source.sessionIds = ['legacy']
  source.draftSessionIds = ['s1', 's2', 's3', 's4']
  h.setDesk({ workId: 'component-work', state: { works: [source] }, settings: {} })
  component(h.editor(), 'WorkHead').props.onContinue({
    preventDefault() {}, stopPropagation() {}, currentTarget: null, clientX: 0, clientY: 0,
  })
  const items = h.getDesk().menu.items
  assert.equal(items.length, 4)
  assert.equal(JSON.stringify(items.slice(0, 3).map(item => item.label)), JSON.stringify(['回到上次对话', '回到更早的对话 2', '回到更早的对话 3']))
  assert.equal(items[3].label, '新对话改这份稿')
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
  let tree = h.render(dialog.type, { ...dialog.props, targets: allTargets() })
  const target = find(tree, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row).startsWith('掘金'))
  target.props.onClick()
  tree = h.render(dialog.type, { ...dialog.props, targets: allTargets() })
  await button(tree, '发布').props.onClick()
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].snapshot, { ...source.current, draftId: 'general' })
})

test('发布弹窗只显平台名，按实际取稿分组并从平台稿默认勾选', async t => {
  const h = harness(t)
  const source = work()
  h.setDesk({
    workId: source.id, settings: {},
    state: {
      works: [source], activeStyleId: 'default',
      styles: [{ id: 'default', name: '默认文风卡' }, { id: 'zh', name: '知乎文风', platforms: ['zhihu'] }],
    },
  })
  await component(h.editor(), 'DraftBar').props.onChange('zhihu')
  component(h.editor(), 'WorkHead').props.onPublish()
  const dialog = component(h.editor(), 'PublishDialog')
  const targets = {
    platforms: [
      { id: 'zhihu', name: '知乎', authenticated: true },
      { id: 'weixin', name: '公众号', authenticated: true },
      { id: 'juejin', name: '掘金', authenticated: true },
    ],
    cms: [],
  }
  const tree = h.render(dialog.type, { ...dialog.props, targets })
  const chip = find(tree, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row) === '知乎')
  assert.ok(chip)
  assert.equal(chip.props['aria-pressed'], true)
  assert.doesNotMatch(textOf(chip), /知乎稿/)
  const head = find(tree, row => row.props?.className === 'md-publish-draft-head')
  assert.match(textOf(head), /知乎稿/)
  assert.match(textOf(head), /知乎文风/)
  assert.ok(find(tree, row => row.props?.className === 'md-publish-draft-target'))
})

test('缺平台稿的目标给写平台稿，勾选按作品记忆并在新平台稿出现后自动选上', t => {
  const h = harness(t)
  const source = work()
  h.setDesk({ workId: source.id, settings: {}, state: { works: [source], styles: [] } })
  component(h.editor(), 'WorkHead').props.onPublish()
  let dialog = component(h.editor(), 'PublishDialog')
  let tree = h.render(dialog.type, { ...dialog.props, targets: allTargets() }, 'publish-first')
  const juejin = find(tree, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row) === '掘金')
  juejin.props.onClick()
  tree = h.render(dialog.type, { ...dialog.props, targets: allTargets() }, 'publish-first')
  assert.ok(button(tree, '写平台稿'))

  const reopened = h.render(dialog.type, { ...dialog.props, targets: allTargets() }, 'publish-reopen')
  assert.equal(find(reopened, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row) === '掘金').props['aria-pressed'], true)

  source.variants.xiaohongshu = { current: { title: '小红书稿', article: '正文', rev: 1 } }
  dialog = component(h.editor(), 'PublishDialog')
  const fresh = h.render(dialog.type, { ...dialog.props, targets: allTargets() }, 'publish-new-draft')
  assert.equal(find(fresh, row => row.type === 'button' && row.props.className?.includes('md-chip') && textOf(row) === '小红书').props['aria-pressed'], true)
})

test('发布体检按目标平台硬限制列出阻断与提示', async t => {
  const h = harness(t)
  const source = work()
  source.variants.xiaohongshu = { current: { title: '题'.repeat(21), article: '文'.repeat(1001), rev: 1, contentRev: 1 } }
  h.setDesk({ workId: source.id, settings: {}, state: { works: [source], styles: [] } })
  await component(h.editor(), 'DraftBar').props.onChange('xiaohongshu')
  component(h.editor(), 'WorkHead').props.onPublish()
  const dialog = component(h.editor(), 'PublishDialog')
  const tree = h.render(dialog.type, { ...dialog.props, targets: allTargets() }, 'publish-xhs')
  const text = textOf(tree)
  assert.match(text, /平台上限 20 字/)
  assert.match(text, /平台上限 1000 字/)
  assert.match(text, /至少需要 1 张图片/)
})

test('发布目标未加载显示等待态，发布后只留安静的去提炼链接', t => {
  const h = harness(t)
  const source = work()
  h.setDesk({ workId: source.id, settings: {}, state: { works: [source], styles: [] } })
  component(h.editor(), 'WorkHead').props.onPublish()
  const dialog = component(h.editor(), 'PublishDialog')
  let tree = h.render(dialog.type, dialog.props, 'publish-waiting')
  assert.match(textOf(tree), /正在读取发布目标…/)
  assert.equal(find(tree, row => row.type === 'button' && row.props.className?.includes('md-chip')), null)
  assert.doesNotMatch(textOf(tree), /发布成功后记一笔已发布/)

  source.publication = { status: 'published', dispatches: [] }
  tree = h.render(dialog.type, { ...dialog.props, work: source }, 'publish-waiting')
  assert.ok(button(tree, '去提炼这篇的腔调'))
  assert.equal(button(tree, '关闭'), null)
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

test('StyleView 的设为默认走 set_style 操作', async t => {
  const h = harness(t)
  const state = {
    items: [], works: [], skills: [],
    styles: [
      { id: 'active', name: '生效', platforms: [], samples: [] },
      { id: 'other', name: '待切换', platforms: [], samples: [] },
    ],
    activeStyleId: 'active', styleProposals: {},
  }
  h.setDesk({ state })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const ops = JSON.parse(options.body).ops
    calls.push(ops)
    return Response.json({ ...applyOps(state, ops), state })
  })
  const tree = h.render(h.StyleView)
  const card = find(tree, row => row.type?.name === 'StyleCard' && row.props?.style?.id === 'other')
  assert.ok(card)
  await card.props.onUse(card.props.style)
  assert.deepEqual(calls, [[{ op: 'set_style', id: 'other' }]])
})

test('文风卡在名字行内联平台胶囊，默认卡只带默认标记', t => {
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
  assert.doesNotMatch(text, /公众号|知乎|不该出现在卡面的摘要/, '平台名只作可访问名，不上屏')
  assert.match(text, /先讲一个具体的场景。/)
  const group = find(tree, row => row.props?.className === 'md-style-platforms')
  assert.ok(group)
  const tail = find(tree, row => row.props?.className === 'md-style-card-tail')
  assert.ok(tail)
  assert.ok(find(tail, row => row.props?.className === 'md-style-platforms'), '平台胶囊在名字行尾部')
  assert.equal(find(tail, row => row.type === 'button'), null, '默认卡不占用切换按钮')
  assert.equal(group.props.role, 'group')
  assert.equal(group.props['aria-label'], '公众号、知乎')
  const glyphs = React.Children.toArray(group.props.children).filter(child => child?.type?.name === 'PlatformGlyph')
  assert.deepEqual(glyphs.map(glyph => glyph.props.entry.id), ['weixin', 'zhihu'])
  assert.deepEqual(glyphs.map(glyph => glyph.props.label), ['公众号', '知乎'])
  const glyph = h.render(glyphs[0].type, glyphs[0].props)
  assert.equal(glyph.props.role, 'img')
  assert.equal(glyph.props['aria-label'], '公众号')
  assert.equal(glyph.props['data-tooltip'], '公众号')
  assert.equal(textOf(glyph), '公')
})

test('文风卡平台胶囊最多五个，非默认卡悬浮按钮可切换默认', t => {
  const h = harness(t)
  const ids = ['weixin', 'zhihu', 'sspai', 'yuque', 'juejin', 'csdn', 'github']
  const style = {
    id: 'preset_many', name: '多平台文风', platforms: ids,
    samples: ['试音句。'], preset: true,
  }
  const entries = ids.map((id, index) => ({ id, name: '平台' + (index + 1), kind: 'platform', icon: '' }))
  const used = []
  let edited = 0
  const tree = h.render(h.StyleCard, {
    style, active: false, entries, onEdit() { edited += 1 }, onUse(row) { used.push(row) },
  }, 'StyleCard-inactive')
  const group = find(tree, row => row.props?.className === 'md-style-platforms')
  assert.ok(group)
  const glyphs = React.Children.toArray(group.props.children).filter(child => child?.type?.name === 'PlatformGlyph')
  assert.equal(glyphs.length, 5)
  assert.ok(find(tree, row => row.props?.className === 'md-style-platform-more'))
  const use = find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '设为默认「多平台文风」')
  assert.ok(use)
  const tail = find(tree, row => row.props?.className === 'md-style-card-tail')
  assert.ok(tail)
  assert.ok(find(tail, row => row.props?.className === 'md-style-platforms'), '平台胶囊始终在尾部')
  assert.ok(find(tail, row => row.props?.['aria-label'] === '设为默认「多平台文风」'), '切换按钮与平台胶囊共用尾部位置')
  assert.equal(textOf(use), '设为默认')
  let stopped = 0
  use.props.onClick({ stopPropagation() { stopped += 1 } })
  assert.equal(stopped, 1)
  assert.deepEqual(used.map(row => row.id), ['preset_many'])
  assert.equal(edited, 0)
})

test('Hero 展示当前默认标记、切换入口与当前文风的图标、名称与描述', t => {
  const h = harness(t)
  const active = { id: 'preset_deep_story', name: '深度叙事', summary: '一段文风描述。', samples: ['试音句。'], platforms: ['weixin', 'zhihu'] }
  const tree = h.render(h.StyleCover, {
    active, styles: [active], rulesCount: 0, proposedCount: 0,
    onBindings() {}, onDistill() {}, onRules() {},
  })
  const text = textOf(tree)
  assert.match(text, /深度叙事/)
  assert.match(text, /一段文风描述。/)
  assert.match(text, /当前默认/)
  assert.doesNotMatch(text, /更换|通用稿与未绑定平台|同时负责|公众号|知乎|试音句/)
  const switchBtn = find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '切换默认文风')
  assert.ok(switchBtn, '左上角提供切换默认文风的图标按钮')
  assert.equal(switchBtn.props['data-tooltip'], '切换默认文风')
  assert.equal(find(tree, row => row.props?.className === 'md-style-now-platforms'), null)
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
    style, targets: { platforms: [{ id: 'weixin', name: '公众号', authenticated: true }], cms: [] }, siteIcons: {}, knownSites: [], onBindings: id => calls.push(id), onClose() {},
  })
  assert.ok(find(tree, row => row.type?.name === 'PlatformPill' && row.props.entry.name === '公众号'))
  assert.equal(find(tree, row => row.props?.role === 'checkbox'), null)
  const link = button(tree, '去调整平台绑定')
  assert.ok(link)
  link.props.onClick()
  assert.deepEqual(calls, ['preset_deep_story'])
  assert.equal(button(tree, '取消'), null)
})

test('绑定管理用平台图标只列当前已连接平台，搜索显示命中数', t => {
  const h = harness(t)
  const style = {
    id: 'preset_deep_story', name: '深度叙事', platforms: ['weixin', 'site_new'], samples: [],
    summary: '', tone: '', sentences: '', opening: '', structure: '', logic: '', story: '', flow: '', words: [], avoid: [],
  }
  const knownSites = [{ id: 'site_old', name: '旧站' }, { id: 'site_new', name: '新站' }]
  const props = {
    styles: [style], active: style, targets: { platforms: [{ id: 'weixin', name: '公众号', authenticated: true }], cms: [{ id: 'site_new', name: '新站', connected: true }] }, siteIcons: {}, knownSites, focusId: '', onClose() {},
  }
  const renderDialog = () => h.render(h.PlatformBindingDialog, props)
  let tree = renderDialog()
  assert.doesNotMatch(textOf(tree), /新站|旧站/, '平台名只作工具提示，不作为芯片文字')
  const chip = find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '新站')
  assert.ok(chip)
  assert.equal(chip.props['data-tooltip'], '新站')
  assert.equal(textOf(chip), '', '平台芯片只显示图标')
  assert.equal(find(tree, row => row.props?.['aria-label'] === '旧站'), null, '未连接站点不出芯片')
  chip.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: null, clientX: 0, clientY: 0 })
  assert.ok(h.getDesk().menu.items.some(item => item.label === '从《深度叙事》解除'))
  const input = find(tree, row => row.type === 'input')
  input.props.onChange({ target: { value: '新' } })
  tree = renderDialog()
  assert.match(textOf(tree), /1 个匹配/)
  assert.doesNotMatch(textOf(tree), /新站/)
  assert.ok(find(tree, row => row.type === 'button' && row.props?.['aria-label'] === '新站'))
})
