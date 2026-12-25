import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { migrateState } from '../src/seed.js'
import { Store } from '../src/store.js'
import { stylesDir } from '../src/skill-paths.js'
import {
  allSessionIds,
  CONTENT_FIELDS,
  currentSnapshot,
  draftIds,
  draftOf,
  draftSessionIds,
  draftStatus,
  hasUnpublishedChange,
  makeWork,
  publishedEntries,
  resolveDraftId,
} from '../src/work.js'

const NOW = '2026-12-13T12:00:00.000Z'

function stateWithWork(overrides = {}) {
  const work = makeWork({
    id: 'w_1',
    current: { title: '通用标题', article: '通用正文' },
    createdAt: NOW,
    ...overrides,
  })
  return { state: { items: [], capsules: [], works: [work], styles: [], activeStyleId: null }, work }
}

function run(state, op) {
  return applyOps(state, [op])
}

test('work.current仍是通用稿，平台稿有独立内容与rev冲突域', () => {
  const { state, work } = stateWithWork()
  assert.deepEqual(run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 }).errors, [])
  assert.equal(draftOf(work).article, '通用正文')
  assert.equal(draftOf(work, 'weixin').article, undefined)

  run(state, { op: 'update_work', id: work.id, draftId: 'weixin', rev: 0, article: '公众号专稿' })
  run(state, { op: 'update_work', id: work.id, rev: 0, article: '通用稿改动' })
  assert.equal(work.current.rev, 1)
  assert.equal(work.variants.weixin.current.rev, 1)
  assert.equal(work.current.article, '通用稿改动')
  assert.equal(work.variants.weixin.current.article, '公众号专稿')

  const stale = run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 0, article: '过期写回' })
  assert.equal(stale.conflicts[0].rev, 1)
  assert.equal(stale.conflicts[0].draftId, 'weixin')
  assert.equal(work.variants.weixin.current.article, '公众号专稿')
})

test('审读报告记录contentRev，后续内容改动会标记过期', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'update_work', id: work.id, rev: 0, article: '第一版正文' })
  run(state, { op: 'update_work', id: work.id, rev: 1, review: { findings: [{ text: '补证据' }] } })
  assert.equal(work.current.review.contentRev, 1)
  assert.equal(draftStatus(work).reviewStale, false)
  assert.equal(work.current.rev, 2)
  assert.equal(work.current.contentRev, 1)

  run(state, { op: 'write_work', id: work.id, rev: 2, article: '第二版正文' })
  assert.equal(work.current.contentRev, 2)
  assert.equal(draftStatus(work).reviewStale, true)
})

test('平台稿记录来源contentRev，来源后续改动只提示不覆盖', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'update_work', id: work.id, rev: 0, article: '来源第一版' })
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'zhihu', sourceRev: 1 })
  run(state, { op: 'update_work', id: work.id, draftId: 'zhihu', rev: 0, article: '平台自己的第一版' })
  assert.equal(work.variants.zhihu.source.contentRev, 1)
  assert.equal(draftStatus(work, 'zhihu').sourceChanged, false)

  run(state, { op: 'update_work', id: work.id, rev: 1, article: '来源第二版' })
  assert.equal(draftStatus(work, 'zhihu').sourceChanged, true)
  assert.equal(work.variants.zhihu.current.article, '平台自己的第一版')
})

test('显式平台稿重写核验来源与目标rev后才更新来源指针', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  run(state, { op: 'update_work', id: work.id, rev: 0, article: 'general 2' })
  const targetArticle = work.variants.weixin.current.article
  const sourceBefore = structuredClone(work.variants.weixin.source)

  const staleSource = run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 0, sourceDraftId: 'general', sourceRev: 0, article: '不应写入' })
  assert.equal(staleSource.conflicts[0].draftId, 'general')
  assert.equal(work.variants.weixin.current.article, targetArticle)
  assert.deepEqual(work.variants.weixin.source, sourceBefore)

  const staleTarget = run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 3, sourceDraftId: 'general', sourceRev: 1, article: '目标版本冲突' })
  assert.equal(staleTarget.conflicts[0].draftId, 'weixin')
  assert.equal(work.variants.weixin.source.contentRev, sourceBefore.contentRev)

  const rewritten = run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 0, sourceDraftId: 'general', sourceRev: 1, article: '基于最新版重写' })
  assert.deepEqual(rewritten.errors, [])
  assert.deepEqual(work.variants.weixin.source, { draftId: 'general', contentRev: 1 })
  assert.equal(draftStatus(work, 'weixin').sourceChanged, false)
})

test('逐目标发布副本按dispatchSequence保护，不比较不同稿rev', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  run(state, { op: 'update_work', id: work.id, draftId: 'weixin', rev: 0, article: '平台稿内容' })
  const platform = currentSnapshot({ ...work.variants.weixin.current, draftId: 'weixin', dispatchSequence: 8 })
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: platform, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(work.publication.targets.weixin.snapshot.article, '平台稿内容')

  const olderGeneral = currentSnapshot({ ...work.current, draftId: 'general', dispatchSequence: 7 })
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: olderGeneral, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(work.publication.targets.weixin.snapshot.article, '平台稿内容', '更高或更低的稿件rev不决定投递先后')

  const otherTarget = currentSnapshot({ ...work.current, draftId: 'general', dispatchSequence: 9 })
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: otherTarget, dispatch: { platform: 'zhihu', ok: true } })
  assert.equal(work.publication.targets.zhihu.snapshot.article, '通用正文')
  assert.deepEqual(publishedEntries(work).map(entry => entry.targetId), ['weixin', 'zhihu'])
  assert.equal(resolveDraftId(work, 'weixin'), 'weixin')
  assert.equal(resolveDraftId(work, 'cms_blog'), 'general')
  assert.equal(hasUnpublishedChange(work, 'weixin'), false)
})

test('失败回执不覆盖成功副本，旧helper快照保留原文且不读取当前稿', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: { rev: 1, title: '旧标题', article: '旧正文' }, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(work.publication.targets.weixin.snapshot.article, '旧正文')
  run(state, { op: 'update_work', id: work.id, rev: 0, article: '当前新正文' })
  assert.equal(work.publication.targets.weixin.snapshot.article, '旧正文')
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: { rev: 2, title: '失败快照', article: '不应落盘' }, dispatch: { platform: 'weixin', ok: false, error: '断开' } })
  assert.equal(work.publication.targets.weixin.snapshot.article, '旧正文')
  run(state, { op: 'record_work_dispatch', id: work.id, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(work.publication.targets.weixin.snapshot.article, '旧正文')
})

test('带序号却缺稿件身份的损坏快照不会落目标副本', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot: { rev: 1, article: '不明身份', dispatchSequence: 1 }, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(work.publication.targets, undefined)
  assert.equal(work.publication.status, 'published')
})

test('删除平台稿要求其rev，保留每个目标已经成功的副本', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  run(state, { op: 'update_work', id: work.id, draftId: 'weixin', rev: 0, article: '平台正文' })
  const snapshot = currentSnapshot({ ...work.variants.weixin.current, draftId: 'weixin', dispatchSequence: 1 })
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot, dispatch: { platform: 'weixin', ok: true } })
  const deleted = run(state, { op: 'delete_work_variant', id: work.id, draftId: 'weixin', rev: 1 })
  assert.deepEqual(deleted.errors, [])
  assert.deepEqual(draftIds(work), ['general'])
  assert.equal(work.publication.targets.weixin.snapshot.draftId, 'weixin')
  assert.equal(resolveDraftId(work, 'weixin'), 'general')
})

test('legacy已发布副本保留但不猜目标归属', () => {
  const { state, work } = stateWithWork()
  work.published = { title: '旧发布标题', article: '旧发布正文', publishedAt: NOW }
  const legacyState = { ...state, items: [], capsules: [], works: [work], styles: [] }
  migrateState(legacyState)
  assert.equal(work.published.article, '旧发布正文')
  assert.deepEqual(work.publication.targets, undefined)
  assert.equal(publishedEntries(work)[0].legacy, true)
  assert.equal(publishedEntries(work)[0].targetId, null)
  assert.equal(hasUnpublishedChange(work), true)
})

test('create_work_variant 默认建空稿，只留来源指针', () => {
  const { state, work } = stateWithWork()
  run(state, { op: 'update_work', id: work.id, rev: 0, title: '通用题名', tags: ['AI'], digest: '摘要', cover: { src: 'writing-desk/files/a.jpg' } })
  const created = run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 1 })
  assert.deepEqual(created.errors, [])
  assert.deepEqual(work.variants.weixin.current, { rev: 0, contentRev: 0 })
  assert.deepEqual(work.variants.weixin.source, { draftId: 'general', contentRev: 1 })
  for (const field of CONTENT_FIELDS) assert.equal(work.variants.weixin.current[field], undefined)
  const stale = run(state, { op: 'create_work_variant', id: work.id, draftId: 'zhihu', sourceRev: 0 })
  assert.equal(stale.conflicts[0].rev, 1)
})

test('会话写回记录当时平台文风，人工编辑与审读不覆盖', () => {
  const { state, work } = stateWithWork()
  state.styles = [
    { id: 'style_weixin', name: '公众号腔', platforms: ['weixin'] },
    { id: 'style_default', name: '默认腔' },
  ]
  state.activeStyleId = 'style_default'
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 0, article: '平台正文' })
  assert.deepEqual(work.variants.weixin.style, { id: 'style_weixin', name: '公众号腔' })
  run(state, { op: 'update_work', id: work.id, draftId: 'weixin', rev: 1, article: '人工修改' })
  assert.deepEqual(work.variants.weixin.style, { id: 'style_weixin', name: '公众号腔' })
  state.styles.find(row => row.id === 'style_weixin').name = '公众号腔改'
  run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 2, review: { findings: [] } })
  run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 3, workflow: { pendingInputs: ['补一句'] } })
  assert.deepEqual(work.variants.weixin.style, { id: 'style_weixin', name: '公众号腔' }, '审读与待补输入不算内容，不覆盖写作时快照')
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'zhihu', sourceRev: 0 })
  run(state, { op: 'write_work', id: work.id, draftId: 'zhihu', rev: 0, review: { findings: [] } })
  assert.equal(work.variants.zhihu.style, undefined, '只有审读的写回不记录文风')
})

test('hasUnpublishedChange 逐目标比较，新平台稿不算改动', () => {
  const { state, work } = stateWithWork()
  assert.equal(hasUnpublishedChange(work, 'weixin'), true, '没有平台稿时按通用稿正文判断')
  assert.equal(hasUnpublishedChange(work, 'general'), true, '通用稿有正文但没发布过，按该目标算改动')
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  assert.equal(hasUnpublishedChange(work, 'weixin'), false, '新平台空稿不算改动')
  assert.equal(hasUnpublishedChange(work), false, '没有发布记录不显示有改动')
  run(state, { op: 'write_work', id: work.id, draftId: 'weixin', rev: 0, article: '平台正文' })
  assert.equal(hasUnpublishedChange(work, 'weixin'), false, '新平台稿有正文也不算已发布目标的改动')

  const snapshot = currentSnapshot({ ...work.current, draftId: 'general', dispatchSequence: 1 })
  run(state, { op: 'record_work_dispatch', id: work.id, snapshot, dispatch: { platform: 'zhihu', ok: true } })
  assert.equal(hasUnpublishedChange(work, 'zhihu'), false)
  assert.equal(hasUnpublishedChange(work), false, '未发布的平台稿不参与整体比对')
  run(state, { op: 'update_work', id: work.id, rev: 0, article: '通用新版' })
  assert.equal(hasUnpublishedChange(work, 'zhihu'), true)
  assert.equal(hasUnpublishedChange(work), true)

  const second = stateWithWork()
  run(second.state, { op: 'create_work_variant', id: second.work.id, draftId: 'weixin', sourceRev: 0 })
  run(second.state, { op: 'write_work', id: second.work.id, draftId: 'weixin', rev: 0, article: '公众号正文' })
  const weixinSnapshot = currentSnapshot({ ...second.work.variants.weixin.current, draftId: 'weixin', dispatchSequence: 1 })
  run(second.state, { op: 'record_work_dispatch', id: second.work.id, snapshot: weixinSnapshot, dispatch: { platform: 'weixin', ok: true } })
  run(second.state, { op: 'update_work', id: second.work.id, rev: 0, article: '通用新正文' })
  assert.equal(hasUnpublishedChange(second.work, 'weixin'), false, '该目标仍取发布时的平台稿比对')
  assert.equal(hasUnpublishedChange(second.work, 'general'), true)

  const third = stateWithWork()
  const generalSnapshot = currentSnapshot({ ...third.work.current, draftId: 'general', dispatchSequence: 1 })
  run(third.state, { op: 'record_work_dispatch', id: third.work.id, snapshot: generalSnapshot, dispatch: { platform: 'weixin', ok: true } })
  run(third.state, { op: 'create_work_variant', id: third.work.id, draftId: 'weixin', sourceRev: 0 })
  run(third.state, { op: 'write_work', id: third.work.id, draftId: 'weixin', rev: 0, article: '平台新稿' })
  assert.equal(hasUnpublishedChange(third.work, 'weixin'), true, '已发布目标换了指定稿件也要重新发布')
})

test('排期只在成功发布到匹配平台后消费', () => {
  const item = (id, overrides = {}) => ({ id, kind: 'note', title: id, body: '', tags: [], status: 'idea', personaIds: [], createdAt: NOW, scheduledAt: null, ...overrides })
  const state = {
    items: [item('it_1'), item('it_2', { scheduledAt: '2026-12-20T10:00:00.000Z', status: 'outline' }), item('it_3', { scheduledAt: '2026-12-20T10:00:00.000Z', status: 'outline', platform: 'zhihu' })],
    capsules: [{ id: 'cap_1', name: '堆', itemIds: ['it_1', 'it_2', 'it_3'] }],
    works: [],
    styles: [],
    activeStyleId: null,
  }
  const first = run(state, { op: 'create_work', capsuleIds: ['cap_1'] })
  assert.doesNotMatch(first.receipts[0].text, /已消费/)
  assert.equal(state.items.find(row => row.id === 'it_2').scheduledAt, '2026-12-20T10:00:00.000Z', '建稿不吃排期')
  const reused = run(state, { op: 'create_work', capsuleIds: ['cap_1'] })
  assert.equal(reused.receipts[0].target, first.receipts[0].target)
  assert.doesNotMatch(reused.receipts[0].text, /已消费/)

  const workId = first.receipts[0].target
  const wrote = run(state, { op: 'write_work', id: workId, rev: 0, article: '第一版正文' })
  assert.equal(wrote.receipts[0].scheduleConsumed, 0)
  assert.equal(state.items.find(row => row.id === 'it_2').scheduledAt, '2026-12-20T10:00:00.000Z', '写正文不吃排期')
  run(state, { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'weixin', ok: false, error: '断开' } })
  assert.equal(state.items.find(row => row.id === 'it_2').scheduledAt, '2026-12-20T10:00:00.000Z', '失败不消费')
  run(state, { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'weixin', ok: true } })
  assert.equal(state.items.find(row => row.id === 'it_1').scheduledAt, null, '未指定平台在任一目标成功时消费')
  assert.equal(state.items.find(row => row.id === 'it_2').scheduledAt, null, '指定平台在对应平台成功时消费')
  assert.equal(state.items.find(row => row.id === 'it_3').scheduledAt, '2026-12-20T10:00:00.000Z', '其他平台排期保留')
  run(state, { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'zhihu', ok: true } })
  assert.equal(state.items.find(row => row.id === 'it_3').scheduledAt, null, '对应平台成功后再消费')
})

test('会话按稿关联，并对遗留作品级会话去重汇总', () => {
  const { state, work } = stateWithWork({ sessionIds: ['legacy', 'shared'], draftSessionIds: ['general-session', 'shared'] })
  run(state, { op: 'create_work_variant', id: work.id, draftId: 'weixin', sourceRev: 0 })
  run(state, { op: 'link_work_session', id: work.id, draftId: 'weixin', sessionId: 'weixin-session' })
  assert.deepEqual(draftSessionIds(work), ['legacy', 'general-session', 'shared'])
  assert.deepEqual(draftSessionIds(work, 'weixin'), ['legacy', 'shared', 'weixin-session'])
  assert.deepEqual(allSessionIds(work), ['legacy', 'general-session', 'shared', 'weixin-session'])
})

test('风格提案在接受前不改生效卡，接受默认不切换，删除卡清除相关提案', () => {
  const { state } = stateWithWork()
  state.styles = [{ id: 'style_existing', name: '克制', summary: '原规则', words: ['原词'] }]
  state.activeStyleId = 'style_existing'
  const proposed = run(state, { op: 'propose_style', styleId: 'style_existing', summary: '候选规则', words: ['新词'] })
  assert.deepEqual(proposed.errors, [])
  assert.equal(proposed.receipts[0].target, 'style_existing')
  assert.equal(state.styles[0].summary, '原规则')
  assert.deepEqual(state.styleProposals.style_existing.fields.words, ['新词'])

  run(state, { op: 'accept_style_proposal', id: 'style_existing' })
  assert.equal(state.styles[0].summary, '候选规则')
  assert.deepEqual(state.styles[0].words, ['新词'])
  assert.equal(state.activeStyleId, 'style_existing')
  assert.equal(state.styleProposals.style_existing, undefined)

  const newProposal = run(state, { op: 'propose_style', name: '新风格', tone: '短句' }).receipts[0]
  assert.equal(state.styles.some(style => style.id === newProposal.target), false)
  run(state, { op: 'delete_style_proposal', id: newProposal.target })
  assert.equal(state.styles.some(style => style.id === newProposal.target), false)

  run(state, { op: 'propose_style', styleId: 'style_existing', tone: '更轻' })
  run(state, { op: 'delete_style', id: 'style_existing' })
  assert.equal(state.styleProposals.style_existing, undefined)
})

test('风格提案随state持久化形状保留，重新迁移后仍不写入styles', () => {
  const { state } = stateWithWork()
  state.styles = [{ id: 'style_existing', name: '原样', summary: '生效' }]
  run(state, { op: 'propose_style', styleId: 'style_existing', summary: '待接受' })
  const persisted = JSON.parse(JSON.stringify(state))
  migrateState(persisted)
  assert.equal(persisted.styles[0].summary, '生效')
  assert.equal(persisted.styleProposals.style_existing.fields.summary, '待接受')
  run(persisted, { op: 'delete_style_proposal', id: 'style_existing' })
  assert.equal(persisted.styleProposals.style_existing, undefined)
})

test('Store重启保留待确认提案，只有接受后才写风格源文件', async () => {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-variants-'))
  const root = join(home, 'writing-desk')
  try {
    const store = new Store(root, { home })
    const first = await store.read()
    const proposal = await store.mutate('提候选风格', state => applyOps(state, [{ op: 'propose_style', name: '待接受风格', summary: '候选摘要' }]))
    const id = proposal.receipts[0].target
    assert.equal(first.styles.some(style => style.id === id), false)
    assert.deepEqual(await readdir(stylesDir(home)).then(names => names.filter(name => name.includes(id))), [])

    const reopened = new Store(root, { home })
    const restored = await reopened.read()
    assert.equal(restored.styleProposals[id].fields.summary, '候选摘要')
    assert.equal(restored.styles.some(style => style.id === id), false)

    await reopened.mutate('接受候选风格', state => applyOps(state, [{ op: 'accept_style_proposal', id }]))
    const afterAccept = new Store(root, { home })
    const accepted = await afterAccept.read()
    assert.equal(accepted.styles.find(style => style.id === id).summary, '候选摘要')
    assert.equal(accepted.styleProposals[id], undefined)
    assert.ok((await readdir(stylesDir(home))).some(name => name.includes(id)))

    const another = await afterAccept.mutate('提议但拒绝', state => applyOps(state, [{ op: 'propose_style', name: '不接受', summary: '丢弃' }]))
    const rejectedId = another.receipts[0].target
    const afterRejectRestart = new Store(root, { home })
    await afterRejectRestart.read()
    await afterRejectRestart.mutate('拒绝提案', state => applyOps(state, [{ op: 'delete_style_proposal', id: rejectedId }]))
    const finalStore = new Store(root, { home })
    const final = await finalStore.read()
    assert.equal(final.styleProposals[rejectedId], undefined)
    assert.equal(final.styles.some(style => style.id === rejectedId), false)
    const stateFile = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'))
    assert.equal(stateFile.styleProposals[rejectedId], undefined)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
