import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applyOps } from '../src/ops.js'
import { apply as registerTools } from '../src/preset-tool.js'
import { apply as registerSkills } from '../src/preset-skill.js'
import { Store } from '../src/store.js'

async function withDesk(run, sessionQuery) {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-modules-'))
  try {
    const store = new Store(dir)
    await store.read()
    const definitions = new Map()
    registerTools({ get: name => name === 'writingDesk' ? { store } : name === 'sessionQuery' ? sessionQuery : undefined, tools: { register: tool => definitions.set(tool.name, tool) } })
    const created = await store.mutate('新建作品', draft => applyOps(draft, [{ op: 'create_work' }]))
    await run({ store, tools: definitions, workId: created.receipts[0].target })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('read 分页可拼回超过单页上限的完整正文，默认预览明确下一 offset', async () => {
  await withDesk(async ({ store, tools, workId }) => {
    const article = '开头\n' + '正文不能只读预览。'.repeat(6000) + '\n结尾'
    await store.mutate('已有完整长文', draft => applyOps(draft, [{ op: 'write_work', id: workId, rev: 0, article }]))
    const read = tools.get('writing_desk_read')
    const preview = (await read.execute({ workIds: [workId] })).works[0]
    assert.equal(preview.draftId, 'general')
    assert.equal(preview.existingDraft.text.length, 1200)
    assert.equal(preview.existingDraft.truncated, true)
    assert.equal(preview.existingDraft.nextOffset, 1200)
    assert.equal(preview.existingDraft.total, article.length)
    const parts = []
    let offset = 0
    do {
      const work = (await read.execute({ workIds: [workId], fullArticle: true, articleOffset: offset, articleLimit: 90000 })).works[0]
      assert.equal(work.existingDraft.offset, offset)
      assert.ok(work.existingDraft.text.length <= 20000)
      parts.push(work.existingDraft.text)
      offset = work.existingDraft.nextOffset
    } while (offset !== null)
    assert.equal(parts.join(''), article)
    await assert.rejects(read.execute({ workIds: [workId], fullArticle: true, articleOffset: -1 }), /articleOffset/)
  })
})

test('read 灵感正文默认 4000 字预览，可用 fullBody 按 bodyNextOffset 拼回全文', async () => {
  await withDesk(async ({ store, tools }) => {
    const body = '开头\n' + '灵感正文不能只读预览。'.repeat(1000) + '\n结尾'
    const created = await store.mutate('长灵感', draft => applyOps(draft, [{ op: 'add_item', title: '长灵感', body }]))
    const itemId = created.receipts[0].target
    const read = tools.get('writing_desk_read')
    const preview = (await read.execute({ itemIds: [itemId] })).items[0]
    assert.equal(preview.body.length, 4000)
    assert.equal(preview.bodyTruncated, true)
    assert.equal(preview.bodyOffset, 0)
    assert.equal(preview.bodyTotal, body.length)
    assert.equal(preview.bodyNextOffset, 4000)
    const parts = []
    let offset = 0
    do {
      const item = (await read.execute({ itemIds: [itemId], fullBody: true, bodyOffset: offset, bodyLimit: 90000 })).items[0]
      assert.equal(item.bodyOffset, offset)
      assert.ok(item.body.length <= 20000)
      parts.push(item.body)
      offset = item.bodyNextOffset
    } while (offset !== null)
    assert.equal(parts.join(''), body)
    await assert.rejects(read.execute({ itemIds: [itemId], fullBody: true, bodyOffset: -1 }), /bodyOffset/)
  })
})

test('write 可原子创建平台稿并写回；读取区分稿件，来源或目标冲突不留半成品', async () => {
  await withDesk(async ({ store, tools, workId }) => {
    const write = tools.get('writing_desk_write')
    const read = tools.get('writing_desk_read')
    const initial = (await read.execute({ workIds: [workId] })).works[0]
    const source = await write.execute({ workId, rev: initial.rev, title: '通用题名', article: '通用正文' })
    const sourceRev = source.rev
    const created = await write.execute({
      workId,
      draftId: 'weixin',
      create: true,
      sourceDraftId: 'general',
      sourceRev,
      title: '公众号题名',
      article: '公众号正文',
    })
    assert.equal(created.draftId, 'weixin')
    assert.equal(created.proposed, undefined)
    const general = (await read.execute({ workIds: [workId], draftId: 'general' })).works[0]
    const weixin = (await read.execute({ workIds: [workId], draftId: 'weixin', fullArticle: true })).works[0]
    assert.equal(general.existingDraft.text, '通用正文')
    assert.equal(weixin.existingDraft.text, '公众号正文')
    assert.deepEqual(weixin.drafts.map(row => row.draftId), ['general', 'weixin'])
    assert.equal(weixin.sourceChanged, false)
    assert.equal(weixin.limits.titleMax, 64)
    assert.ok(weixin.style.voice)
    assert.equal(weixin.source.sourceDraftId, 'general')
    assert.equal(weixin.sourceDraftId, 'general')
    await assert.rejects(write.execute({ workId, draftId: 'zhihu', create: true, sourceDraftId: 'general', sourceRev: 0, article: '不能基于过期来源建稿' }), { status: 409 })
    assert.deepEqual((await read.execute({ workIds: [workId] })).works[0].drafts.map(row => row.draftId), ['general', 'weixin'])
    await assert.rejects(write.execute({ workId, draftId: 'weixin', create: true, sourceRev, article: '不能覆盖已有稿' }), /存在|already/i)
    assert.equal((await read.execute({ workIds: [workId], draftId: 'weixin', fullArticle: true })).works[0].existingDraft.text, '公众号正文')
    await assert.rejects(write.execute({ workId, draftId: 'zhihu', create: true, sourceDraftId: 'general', article: '缺来源版本' }), /sourceRev/)
    await assert.rejects(write.execute({ workId, draftId: 'zhihu', create: true, sourceRev, article: 123 }), /没有可写/)
    const missing = (await read.execute({ workIds: [workId], draftId: 'zhihu' })).works[0]
    assert.equal(missing.exists, false, '建稿后的字段写入失败也不能留半成品')
    assert.equal(missing.rev, null)
    assert.deepEqual(missing.drafts.map(row => row.draftId), ['general', 'weixin'])
  })
})

test('风格提炼只新增候选或候选更新，不触碰生效卡；接受时才写入且不默认切换', async () => {
  await withDesk(async ({ store, tools }) => {
    await store.mutate('确认现有风格', state => {
      const { receipts } = applyOps(state, [{ op: 'add_style', name: '已生效', summary: '旧摘要', words: ['旧词'] }])
      applyOps(state, [{ op: 'set_style', id: receipts[0].target }])
      return state
    })
    const addStyle = tools.get('writing_desk_add_style')
    const before = await store.read()
    const existing = before.styles.find(row => row.id === before.activeStyleId)
    const update = await addStyle.execute({ styleId: existing.id, words: ['新证据词'], summary: '新摘要' })
    assert.equal(update.proposed, true)
    assert.equal(update.activated, false)
    let state = await store.read()
    assert.equal(state.activeStyleId, existing.id)
    assert.equal(state.styles.find(row => row.id === existing.id).summary, '旧摘要')
    assert.deepEqual(state.styles.find(row => row.id === existing.id).words, ['旧词'])
    const proposal = state.styleProposals[update.proposalId]
    assert.equal(proposal.styleId, existing.id)
    assert.deepEqual(proposal.fields.words, ['新证据词'])
    const created = await addStyle.execute({ name: '新候选', summary: '候选摘要' })
    state = await store.read()
    assert.equal(state.styles.some(row => row.name === '新候选'), false)
    assert.equal(state.activeStyleId, existing.id)
    assert.ok(state.styleProposals[created.proposalId])
    await store.mutate('作者接受新候选', draft => applyOps(draft, [{ op: 'accept_style_proposal', id: created.proposalId }]))
    state = await store.read()
    assert.ok(state.styles.some(row => row.id === created.styleId && row.name === '新候选'))
    assert.equal(state.activeStyleId, existing.id)
    assert.equal(state.styleProposals[created.proposalId], undefined)
    await store.mutate('作者接受迭代', draft => applyOps(draft, [{ op: 'accept_style_proposal', id: update.proposalId }]))
    state = await store.read()
    const accepted = state.styles.find(row => row.id === existing.id)
    assert.equal(accepted.summary, '新摘要')
    assert.deepEqual(accepted.words, ['新证据词'])
    assert.equal(state.activeStyleId, existing.id)
  })
})

test('style_material 合并同作品多个稿件与重复投递正文，样本支持仍按作品计', async () => {
  await withDesk(async ({ store, tools, workId }) => {
    await store.mutate('准备多个平台稿', draft => applyOps(draft, [
      { op: 'write_work', id: workId, rev: 0, article: '同一段发布正文' },
      { op: 'create_work_variant', id: workId, draftId: 'weixin', sourceRev: 1, sourceDraftId: 'general' },
      { op: 'write_work', id: workId, draftId: 'weixin', rev: 0, article: '同一段发布正文' },
      { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'weixin', ok: true }, snapshot: { draftId: 'general', rev: 1, article: '同一段发布正文' } },
      { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'zhihu', ok: true }, snapshot: { draftId: 'weixin', rev: 1, article: '同一段发布正文' } },
    ]))
    const materialTool = tools.get('writing_desk_style_material')
    const result = await materialTool.execute({ workIds: [workId, workId] })
    assert.equal((result.material.match(/同一段发布正文/g) ?? []).length, 1)
    assert.equal(result.entries.length, 1)
    assert.equal(result.entries[0].workId, workId)
    assert.equal(result.entries[0].support, 1)
  })
})

test('材料工具允许缺正文的历史成功作品读对话与缺口，不误记已经提炼正文', async () => {
  const asked = []
  await withDesk(async ({ store, tools, workId }) => {
    await store.mutate('历史发布缺正文', draft => applyOps(draft, [
      { op: 'record_work_dispatch', id: workId, dispatch: { platform: 'zhihu', ok: true }, snapshot: { draftId: 'zhihu', dispatchSequence: 8 } },
      { op: 'link_work_session', id: workId, draftId: 'general', sessionId: 'history-session' },
    ]))
    const material = tools.get('writing_desk_style_material')
    const result = await material.execute({ workIds: [workId] })
    assert.deepEqual(asked, ['history-session'])
    assert.equal(result.entries.length, 1)
    assert.match(result.material, /历史创作取舍/)
    assert.match(result.missing[0].reason, /成功.*发布正文缺失/)
    assert.equal((await store.read()).works.find(row => row.id === workId).distilledAt, undefined)
    const created = await store.mutate('真正空作品', draft => applyOps(draft, [{ op: 'create_work' }]))
    await assert.rejects(material.execute({ workIds: [created.receipts[0].target] }), /没有正文/)
  }, {
    readSession: async id => {
      asked.push(id)
      return { events: [{ type: 'user/message', data: { content: [{ type: 'text', text: '历史创作取舍' }] } }] }
    },
  })
})

test('skill provider 可独立载入每项任务，静态任务无需读取作者状态', async () => {
  const providers = []
  let reads = 0
  registerSkills({
    get: name => name === 'writingDesk' ? { store: { read: async () => { reads += 1; return {} } } } : undefined,
    skills: { registerProvider: create => providers.push(create()) },
  })
  const [provider] = providers
  const candidates = await provider.list()
  assert.deepEqual(candidates.map(row => row.name), [
    'writing-desk-rules', 'writing-desk-craft', 'writing-desk-intent', 'writing-desk-write',
    'writing-desk-review', 'writing-desk-polish', 'writing-desk-visual', 'writing-desk-rewrite', 'writing-desk-distill',
  ])
  for (const candidate of candidates.filter(row => row.name !== 'writing-desk-rules')) {
    const definition = await provider.get(candidate)
    assert.ok(definition.content.trim())
    assert.deepEqual(definition.invocation, { modelInvocable: true, userInvocable: true })
    assert.equal(definition.resourceBase.kind, 'directory')
  }
  assert.equal(reads, 0)
  await provider.get(candidates[0])
  assert.equal(reads, 1)
})

test('显式根据最新来源重写平台稿才刷新来源标记，过期来源拒写', async () => {
  await withDesk(async ({ tools, workId }) => {
    const write = tools.get('writing_desk_write')
    const read = tools.get('writing_desk_read')
    const source = await write.execute({ workId, rev: 0, article: '来源第一版' })
    const variant = await write.execute({ workId, draftId: 'zhihu', create: true, sourceRev: source.rev, article: '平台第一版' })
    const updatedSource = await write.execute({ workId, rev: source.rev, article: '来源第二版' })
    const edited = await write.execute({ workId, draftId: 'zhihu', rev: variant.rev, article: '平台人工修订' })
    assert.equal((await read.execute({ workIds: [workId], draftId: 'zhihu' })).works[0].sourceChanged, true)
    const rewritten = await write.execute({ workId, draftId: 'zhihu', rev: edited.rev, sourceDraftId: 'general', sourceRev: updatedSource.rev, article: '根据来源第二版重写' })
    assert.equal((await read.execute({ workIds: [workId], draftId: 'zhihu' })).works[0].sourceChanged, false)
    await write.execute({ workId, rev: updatedSource.rev, article: '来源第三版' })
    await assert.rejects(write.execute({ workId, draftId: 'zhihu', rev: rewritten.rev, sourceDraftId: 'general', sourceRev: updatedSource.rev, article: '过期来源重写' }), { status: 409 })
    const current = (await read.execute({ workIds: [workId], draftId: 'zhihu' })).works[0]
    assert.equal(current.existingDraft.text, '根据来源第二版重写')
    assert.equal(current.sourceChanged, true)
    await assert.rejects(write.execute({ workId, draftId: 'zhihu', rev: rewritten.rev, sourceDraftId: 'general', article: '缺来源版本' }), /sourceRev/)
  })
})
