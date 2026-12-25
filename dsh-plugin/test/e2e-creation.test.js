import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import { Store } from '../src/store.js'
import * as tools from '../src/preset-tool.js'
import * as skills from '../src/preset-skill.js'
import { skillPath, stylesDir } from '../src/skill-paths.js'

function creationScope(store) {
  const desk = { store }
  const registeredTools = []
  const providers = []
  const ctx = {
    get: name => (name === 'writingDesk' ? desk : undefined),
    tools: { register: definition => registeredTools.push(definition) },
    skills: { registerProvider: create => providers.push(create({ signal: new AbortController().signal, invalidate() {} })) },
  }
  tools.apply(ctx)
  skills.apply(ctx)
  return { registeredTools, providers }
}

async function loadSkill(providers, name) {
  const candidates = []
  for (const provider of providers) candidates.push(...(await provider.list({})))
  const candidate = candidates.find(row => row.name === name)
  assert.ok(candidate, `创作模式里没有候选 skill ${name}`)
  for (const provider of providers) {
    const definition = await provider.get(candidate, {})
    if (definition) return definition
  }
  assert.fail(`没有 provider 能提供 ${name}`)
}

test('端到端:从取素材、加载 skill 到规则沉淀回流,全程同一份状态', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wfd-e2e-'))
  try {
    const store = new Store(dir)
    await store.read()
    const { registeredTools, providers } = creationScope(store)
    const byName = name => {
      const tool = registeredTools.find(row => row.name === name)
      assert.ok(tool, `创作模式缺少工具 ${name}`)
      return tool
    }
    const read = byName('writing_desk_read')
    const write = byName('writing_desk_write')
    const addRule = byName('writing_desk_add_rule')
    const addStyle = byName('writing_desk_add_style')

    const material = await read.execute({ query: 'AI' })
    assert.ok(material.total >= 1, '种子库里应有可写的素材')
    await read.execute({ capsuleIds: [(await store.read()).capsules[0].id] })

    const candidates = []
    for (const provider of providers) candidates.push(...(await provider.list({})))
    assert.deepEqual(candidates.map(row => row.name), ['writing-desk-rules', 'writing-desk-craft', 'writing-desk-intent', 'writing-desk-write', 'writing-desk-review', 'writing-desk-polish', 'writing-desk-visual', 'writing-desk-rewrite', 'writing-desk-distill'])
    const [rulesCandidate, craftCandidate] = candidates
    assert.match(rulesCandidate.description, /动笔前加载.*writing-desk-craft/)
    assert.match(craftCandidate.description, /本次意图与稿件状态.*writing-desk-rules/)
    const rules0 = await loadSkill(providers, 'writing-desk-rules')
    const craft0 = await loadSkill(providers, 'writing-desk-craft')
    assert.match(rules0.content, /工作台|风格|规则/, '没有沉淀时说明去哪里沉淀')
    assert.ok(craft0.resourceBase.path)
    const taskDefinitions = await Promise.all(candidates.filter(row => row.name !== 'writing-desk-rules').map(candidate => loadSkill(providers, candidate.name)))
    assert.ok(taskDefinitions.every(definition => definition.content && definition.resourceBase.kind === 'directory'))
    assert.equal(write.parameters.properties.note, undefined, '写回工具没有 note 参数,skill 不得指向它')

    const created = await store.mutate('开始成稿', draft => applyOps(draft, [{ op: 'create_work', itemIds: ['seed_1'] }]))
    const workId = created.receipts[0].target
    const initial = await read.execute({ workIds: [workId] })
    const first = await write.execute({ workId, rev: initial.works[0].rev, intent: { purpose: '种草', status: 'confirmed' } })
    assert.equal(first.rev, 1)
    const second = await write.execute({ workId, rev: first.rev, article: '# 初稿\n\n正文', coverText: '实测' })
    assert.equal(second.rev, 2)
    const review = await write.execute({ workId, rev: second.rev, review: { findings: [{ axis: 'standards', severity: 'P1', location: '开头', quote: '正文', suggestion: '补判断' }] } })
    assert.equal(review.rev, 3)
    const fresh = await read.execute({ workIds: [workId] })
    assert.equal(fresh.works[0].rev, 3)
    assert.equal(fresh.works[0].reviewStale, false)
    assert.equal(fresh.works[0].existingDraft.text, '# 初稿\n\n正文')

    const platform = await write.execute({ workId, draftId: 'zhihu', create: true, sourceRev: review.rev, article: '先回答问题。\n\n具体论证。' })
    assert.equal(platform.draftId, 'zhihu')
    const platformRead = (await read.execute({ workIds: [workId], draftId: 'zhihu', fullArticle: true })).works[0]
    assert.equal(platformRead.existingDraft.text, '先回答问题。\n\n具体论证。')
    assert.equal(platformRead.hasReview, false)
    assert.equal((await read.execute({ workIds: [workId] })).works[0].existingDraft.text, '# 初稿\n\n正文')

    const proposed = await addRule.execute({
      name: '开头先给结论',
      rule: '以后每篇开头先给结论,再补一个具体场景。',
      observation: '你在 3 篇里都是开头先给结论。',
      evidence: '《甲》发布稿:第一句;《乙》创作对话:第二轮',
      support: 3,
    })
    assert.equal(proposed.proposed, true)
    const newRule = (await store.read()).skills.find(row => row.name === '开头先给结论')
    assert.equal(newRule.status, 'proposed')
    const beforeConfirm = await loadSkill(providers, 'writing-desk-rules')
    assert.doesNotMatch(beforeConfirm.content, /开头先给结论,再补一个具体场景/)

    await store.mutate('用户确认规则', draft => applyOps(draft, [{ op: 'update_skill', id: newRule.id, status: 'active' }]))
    const afterConfirm = await loadSkill(providers, 'writing-desk-rules')
    assert.match(afterConfirm.content, /- \*\*开头先给结论\*\*:以后每篇开头先给结论,再补一个具体场景。/)
    assert.match(afterConfirm.content, /怎么用这些规则/)
    assert.doesNotMatch(afterConfirm.content, /《甲》发布稿:第一句/)

    const styled = await addStyle.execute({ name: '我的腔调', summary: '短句、说人话', tone: '克制', samples: ['哈哈哈哈'] })
    assert.ok(styled.styleId)
    assert.equal(styled.proposed, true)
    await assert.rejects(readFile(join(stylesDir(dir), `${styled.styleId}.md`)), { code: 'ENOENT' })
    const pendingStyle = await loadSkill(providers, 'writing-desk-rules')
    assert.doesNotMatch(pendingStyle.content, /我的腔调/)
    await store.mutate('用户接受并选择风格', draft => applyOps(draft, [{ op: 'accept_style_proposal', id: styled.proposalId, activate: true }]))
    await addStyle.execute({ name: '候选腔', summary: '待确认', activate: false })
    const withStyle = await loadSkill(providers, 'writing-desk-rules')
    assert.match(withStyle.content, /我的腔调/)
    assert.match(withStyle.content, /短句、说人话/)
    assert.doesNotMatch(withStyle.content, /待确认/, 'activate=false 的候选卡不进实时 skill')

    await assert.rejects(write.execute({ workId, rev: 1, article: '过期稿' }), /在别处更新过/)
    const baseline = await read.execute({ workIds: [workId] })
    const final = await write.execute({ workId, rev: baseline.works[0].rev, article: '# 定稿\n\n按规则写的正文' })
    assert.equal(final.rev, 4)
    assert.equal((await read.execute({ workIds: [workId] })).works[0].reviewStale, true)
    assert.equal((await read.execute({ workIds: [workId], draftId: 'zhihu' })).works[0].sourceChanged, true)
    const skillMd = await readFile(skillPath(dir), 'utf8')
    assert.match(skillMd, /开头先给结论,再补一个具体场景/)
    assert.doesNotMatch(skillMd, /待确认/)
    const styleMd = await readFile(join(stylesDir(dir), `${styled.styleId}.md`), 'utf8')
    assert.match(styleMd, /name: 我的腔调/)
    assert.doesNotMatch(styleMd, /待确认/)
    assert.equal((await store.read()).works.find(row => row.id === workId).current.article, '# 定稿\n\n按规则写的正文')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('writing_desk_write 写正文不消费排期，成功投递后才消费', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wfd-e2e-schedule-'))
  try {
    const store = new Store(dir)
    await store.read()
    const { registeredTools } = creationScope(store)
    const write = registeredTools.find(row => row.name === 'writing_desk_write')
    assert.ok(write, '创作模式缺少 writing_desk_write')
    const created = await store.mutate('开始成稿', draft => applyOps(draft, [{ op: 'create_work', itemIds: ['seed_2'] }]))
    const workId = created.receipts[0].target
    assert.ok((await store.read()).items.find(row => row.id === 'seed_2').scheduledAt, '建稿保留示例排期')

    const first = await write.execute({ workId, rev: 0, article: '# 第一篇\n\n正文' })
    assert.equal(first.scheduleConsumed, 0)
    assert.doesNotMatch(first.receipt, /已消费/)
    assert.ok((await store.read()).items.find(row => row.id === 'seed_2').scheduledAt, '写正文不消费排期')
    await store.mutate('成功投递', draft => applyOps(draft, [{ op: 'record_work_dispatch', id: workId, dispatch: { platform: 'weixin', ok: true } }]))
    assert.equal((await store.read()).items.find(row => row.id === 'seed_2').scheduledAt, null, '成功投递后才消费排期')

    const second = await write.execute({ workId, rev: first.rev, article: '# 第二篇\n\n正文' })
    assert.equal(second.scheduleConsumed, 0)
    assert.doesNotMatch(second.receipt, /已消费/)

    await store.mutate('重新排期', draft => applyOps(draft, [{ op: 'schedule_item', id: 'seed_2', scheduledAt: '2026-12-21T12:00:00Z' }]))
    const third = await write.execute({ workId, rev: second.rev, article: '# 第三篇\n\n正文' })
    assert.equal(third.scheduleConsumed, 0)
    assert.ok((await store.read()).items.find(row => row.id === 'seed_2').scheduledAt, '先有正文后加排期不误吃')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('writing_desk_write create=true 原子建平台稿并写回，写正文不消费排期', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wfd-e2e-create-'))
  try {
    const store = new Store(dir)
    await store.read()
    const { registeredTools } = creationScope(store)
    const write = registeredTools.find(row => row.name === 'writing_desk_write')
    const created = await store.mutate('开始成稿', draft => applyOps(draft, [{ op: 'create_work', itemIds: ['seed_2'] }]))
    const workId = created.receipts[0].target
    const result = await write.execute({ workId, draftId: 'weixin', create: true, sourceRev: 0, article: '平台第一篇' })
    assert.equal(result.created, true)
    assert.equal(result.scheduleConsumed, 0)
    const state = await store.read()
    const work = state.works.find(row => row.id === workId)
    assert.equal(work.current.article, '', '通用稿没有被平台稿的正文写入')
    assert.equal(work.variants.weixin.current.article, '平台第一篇')
    assert.ok(state.items.find(row => row.id === 'seed_2').scheduledAt, '写正文不消费排期')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
