import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { buildSeed } from '../src/seed.js'
import { getDesk, setDesk } from '../client/desk.js'
import { produceTargetOptions, startProduce } from '../client/produce.js'
import { setComposer, setSessionWorkspace } from '../client/session-link.js'

const NOW = new Date('2026-12-24T10:00:00+08:00')
let state
let ops

function server(t) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = String(url)
    if (path.endsWith('/ops')) {
      const body = JSON.parse(init.body)
      ops.push(...body.ops)
      const result = applyOps(state, body.ops, { targets: null })
      return Response.json({ ...result, state })
    }
    if (path.endsWith('/state')) return Response.json({ state })
    return Response.json({})
  })
}

function dock() {
  const quotes = []
  const gestures = []
  const sent = []
  setComposer({
    sessionId: 'chat',
    getDraft: () => '',
    setDraft() { throw Error('不能替换用户草稿') },
    send() { sent.push('sent') },
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText(text) { gestures.push(text); return true },
    insertQuote(text, summary) { quotes.push({ text, summary }); return true },
  })
  setSessionWorkspace({ async openWorkspace(_id, before) { before('chat') }, async openSession() {} }, () => 'ws')
  return { quotes, gestures, sent }
}

beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  state = buildSeed(NOW)
  ops = []
  server(t)
  setSessionWorkspace(null)
  setComposer(null)
  setDesk({ state, toast: null, produce: null, produceTarget: null, lastProduce: null })
})

test('无目标线索时只展开紧凑目标选择，选项带平台中文名与绑定文风并预选上次目标', async () => {
  setDesk({ dispatchTargets: { platforms: [
    { id: 'weixin', name: '公众号', authenticated: true },
    { id: 'xiaohongshu', name: '小红书', authenticated: true },
  ], cms: [], hidden: [] } })
  const options = produceTargetOptions()
  assert.deepEqual(options[0], { id: 'weixin', label: '公众号', styleName: '深度叙事', bound: true, general: false })
  assert.ok(options.some(row => row.id === 'xiaohongshu' && row.label === '小红书' && row.styleName === '图片笔记'))
  assert.deepEqual(options.at(-1), { id: 'general', label: '通用稿', styleName: '深度叙事', bound: false, general: true })
  setDesk({ produceTarget: 'xiaohongshu' })
  assert.equal(await startProduce({ itemIds: ['seed_1'] }), false)
  assert.deepEqual(getDesk().produce.input, { itemIds: ['seed_1'] })
  assert.equal(getDesk().produceTarget, 'xiaohongshu')
  assert.equal(state.works.filter(work => !work.demo).length, 0)
  assert.deepEqual(ops, [])
})

test('成稿新建作品、为空平台稿带来源指针，并把引用签与可改请求句放进输入框', async () => {
  const { quotes, gestures, sent } = dock()
  assert.ok(await startProduce({ itemIds: ['seed_1'], targets: ['weixin'] }))
  const work = state.works.find(row => !row.demo)
  assert.ok(work)
  assert.deepEqual(work.sourceItemIds, ['seed_1'])
  assert.equal(work.variants.weixin.source.draftId, 'general')
  const variant = ops.find(op => op.op === 'create_work_variant')
  assert.equal(variant.draftId, 'weixin')
  assert.equal(variant.sourceDraftId, 'general')
  assert.equal(variant.sourceRev, 0)
  assert.equal(quotes.length, 1)
  assert.match(quotes[0].text, /《发布前 10 分钟检查清单》.*draftId=weixin/)
  assert.equal(quotes[0].summary.label, '作品')
  assert.match(gestures[0], /\/writing-desk-craft/)
  assert.match(gestures.at(-1), /深度叙事/)
  assert.match(gestures.at(-1), /draftId=weixin/)
  assert.match(gestures.at(-1), /来源版本 contentRev=0/)
  assert.match(gestures.at(-1), /不要覆盖通用稿/)
  assert.deepEqual(sent, [])
  assert.deepEqual(getDesk().lastProduce, { workId: work.id, draftId: 'weixin', draftIds: ['weixin'] })
})

test('已有作品时复用 workId，已有平台稿不重建，缺的稿按来源补空稿', async () => {
  const workId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  setDesk({ state })
  dock()
  assert.ok(await startProduce({ workId, targets: ['zhihu'] }))
  assert.equal(state.works.filter(row => !row.demo).length, 1)
  assert.equal(state.works.find(row => row.id === workId).variants.zhihu.source.draftId, 'general')
  ops.length = 0
  dock()
  assert.ok(await startProduce({ workId, targets: ['zhihu'] }))
  assert.equal(ops.filter(op => op.op === 'create_work_variant').length, 0)
  assert.equal(state.works.filter(row => !row.demo).length, 1)
})

test('显式通用稿不建平台稿，请求写回 draftId=general', async () => {
  const { quotes, gestures } = dock()
  assert.ok(await startProduce({ itemIds: ['seed_1'], targets: ['general'] }))
  assert.equal(ops.filter(op => op.op === 'create_work_variant').length, 0)
  assert.equal(state.works.find(row => !row.demo).variants.weixin, undefined)
  assert.equal(quotes.length, 1)
  assert.match(quotes[0].text, /draftId=general/)
  assert.match(gestures.at(-1), /通用稿.*draftId=general/)
  assert.doesNotMatch(gestures.at(-1), /不要覆盖通用稿/)
})

test('多目标逐条列出：每个平台各建一份带来源的空稿，引用签与请求句逐条对应', async () => {
  const { quotes, gestures } = dock()
  assert.ok(await startProduce({ itemIds: ['seed_1'], targets: ['weixin', 'xiaohongshu'] }))
  const work = state.works.find(row => !row.demo)
  assert.equal(work.variants.weixin.source.draftId, 'general')
  assert.equal(work.variants.xiaohongshu.source.draftId, 'general')
  assert.deepEqual(quotes.map(row => row.text.match(/draftId=([\w-]+)/)?.[1]), ['weixin', 'xiaohongshu'])
  assert.match(gestures.at(-1), /请按以下目标成稿/)
  assert.match(gestures.at(-1), /draftId=weixin/)
  assert.match(gestures.at(-1), /draftId=xiaohongshu/)
  assert.match(gestures.at(-1), /深度叙事/)
  assert.match(gestures.at(-1), /图片笔记/)
  assert.deepEqual(getDesk().lastProduce.draftIds, ['weixin', 'xiaohongshu'])
})

test('排期平台直接采用：中文平台名归一为标准 ID，不再弹目标选择', async () => {
  const { quotes } = dock()
  assert.ok(await startProduce({ itemIds: ['seed_1'], targets: ['公众号'] }))
  assert.equal(getDesk().produce, null)
  assert.equal(state.works.find(row => !row.demo).variants.weixin.source.draftId, 'general')
  assert.match(quotes[0].text, /draftId=weixin/)
})

test('未显式传 targets 时，已排期灵感的目标平台直接采用', async () => {
  const item = state.items.find(row => row.id === 'seed_2')
  item.scheduledAt = '2026-12-25T12:00:00.000Z'
  item.platform = 'zhihu'
  const { quotes } = dock()
  assert.ok(await startProduce({ itemIds: ['seed_2'] }))
  assert.equal(getDesk().produce, null)
  assert.equal(state.works.find(row => !row.demo).variants.zhihu.source.draftId, 'general')
  assert.match(quotes[0].text, /draftId=zhihu/)
})

test('来源稿按 sourceDraftId 传给平台空稿，缺来源时回落通用稿', async () => {
  const workId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  applyOps(state, [{ op: 'create_work_variant', id: workId, draftId: 'weixin', sourceDraftId: 'general', sourceRev: 0 }])
  setDesk({ state })
  dock()
  assert.ok(await startProduce({ workId, targets: ['zhihu'], sourceDraftId: 'missing' }))
  const variant = ops.find(op => op.op === 'create_work_variant')
  assert.equal(variant.sourceDraftId, 'general')
  dock()
  assert.ok(await startProduce({ workId, targets: ['juejin'], sourceDraftId: 'weixin' }))
  assert.equal(ops.filter(op => op.op === 'create_work_variant').at(-1).sourceDraftId, 'weixin')
})

test('所有成稿入口都走 startProduce，不再各自 createWork', () => {
  for (const file of ['card.jsx', 'capsule.jsx', 'wall.jsx', 'content.jsx', 'reminder.jsx']) {
    const source = readFileSync(new URL(`../client/${file}`, import.meta.url), 'utf8')
    assert.match(source, /startProduce/, `${file} 要走 startProduce`)
    assert.doesNotMatch(source, /\bcreateWork\(/, `${file} 不再自己 createWork`)
  }
  const workEditor = readFileSync(new URL('../client/work-editor.jsx', import.meta.url), 'utf8')
  assert.match(workEditor, /startProduce/, '作品页空态/改写走 startProduce')
})

test('带改写意图时预填改写请求句，而不是从零写一篇', async () => {
  const workId = applyOps(state, [{ op: 'create_work', itemIds: ['seed_1'] }]).receipts[0].target
  applyOps(state, [{ op: 'write_work', id: workId, rev: 0, article: '通用正文' }])
  setDesk({ state })
  const { gestures } = dock()
  assert.ok(await startProduce({ workId, targets: ['weixin'], sourceDraftId: 'general', intent: 'platform' }))
  assert.match(gestures.at(-1), /请按平台改写/)
  assert.match(gestures.at(-1), /把来源「通用稿」改写为公众号/)
  assert.match(gestures.at(-1), /draftId=weixin/)
  assert.match(gestures.at(-1), /来源版本 contentRev=1/)
})
