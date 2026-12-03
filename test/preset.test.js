// 创作模式 scope 隔离骨架(工单 #8 / ADR 0006):preset 声明、四个 harness 工具、
// 两个 skill provider 的静态结构断言与模块行为测试。与 client-wiring.test.js 同一形态:
// 读文件/读模块做纯文本与行为断言;真实 scope 可见性(cordis_inspect_query)属于实机验证阶段。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyOps } from '../src/ops.js'
import * as tools from '../src/preset-tool.js'
import * as skills from '../src/preset-skill.js'
import hostPlugin from '../src/host.js'
import { buildSeed } from '../src/seed.js'
import { Store } from '../src/store.js'
import { workState } from '../src/work.js'

const ROOT = new URL('../', import.meta.url)
const read = file => readFileSync(new URL(file, ROOT), 'utf8')
const PATCH = read('cordis.patch.yml')

// cordis.patch.yml 是「insert 行 + preset 声明」的 YAML。这里只需要断言行结构,
// 不引入 YAML 依赖:按「- id: xxx」行的缩进切块,块延伸到下一个同级行。
function patchBlocks(source) {
  const lines = source.split(/\r?\n/)
  const blocks = []
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(\s*)- (?:id: ([\w-]+)|insert:)/.exec(lines[i])
    if (!match) continue
    const indent = match[1].length
    const text = [lines[i]]
    let j = i + 1
    for (; j < lines.length; j += 1) {
      const next = /^(\s*)- /.exec(lines[j])
      if (next && next[1].length <= indent) break
      text.push(lines[j])
    }
    blocks.push({ id: match[2], text: `${text.join('\n')}\n` })
  }
  return blocks
}

function blockOf(blocks, id) {
  const block = blocks.find(row => row.id === id)
  assert.ok(block, `cordis.patch.yml 里没有 id 为 ${id} 的行`)
  return block
}

test('patch 同时插入全局工作台行与创作模式 preset 行,互不混淆', () => {
  const blocks = patchBlocks(PATCH)
  // 全局 UI 行:工作台侧栏全局注册,不带创作模式的 provider
  const desk = blockOf(blocks, 'writing-desk')
  assert.match(desk.text, /name: '?dsh-writing-desk'?/, '全局行必须挂 dsh-writing-desk 包')
  assert.doesNotMatch(desk.text, /preset-tool|preset-skill|agent-preset/, '全局行不得夹带创作模式的 tool/skill provider')
  // 创作模式 preset 行:Agent Preset 声明(dsh-agent-preset/skills/dsh-doc 的 compositions.md 与
  // dsh-web-app/presets/minimal.patch.yml 是同一写法的官方先例)
  const preset = blockOf(blocks, 'preset-writing')
  assert.match(preset.text, /name: '?@deepseek-ai\/dsh-agent-preset'?/, 'preset 行挂官方 dsh-agent-preset 声明插件')
  assert.match(preset.text, /config:/, 'preset 行带 config(id/name/plugins)')
  assert.match(preset.text, /id: writing\b/, 'config.id 是会话保存的模式标识(创作模式)')
  assert.match(preset.text, /plugins:/, 'preset 必须带 plugins 子列表')
})

test('preset 的 plugins 子项只有本插件两个 provider 与官方 skill 消费 tool', () => {
  const blocks = patchBlocks(PATCH)
  const preset = blockOf(blocks, 'preset-writing')
  const desk = blockOf(blocks, 'writing-desk')
  // 子项 name 引用本包子路径(profile 根 node_modules 解析,见 package.json exports)
  for (const name of ['dsh-writing-desk/preset-tool', 'dsh-writing-desk/preset-skill', '@deepseek-ai/dsh-tool-skill']) {
    const escaped = name.replace(/[/.]/g, '\\$&')
    assert.match(preset.text, new RegExp(`name: '?${escaped}'?`), `plugins 子项缺少 ${name}`)
    // 隔离铁律(工单 #55):provider 只出现在 preset 块里,不进任何全局行
    assert.doesNotMatch(desk.text, new RegExp(escaped), `${name} 混进了全局工作台行`)
  }
})

test('package.json exports 暴露两个 provider 子路径供 preset 子项引用', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.exports['./preset-tool'], './src/preset-tool.js')
  assert.equal(pkg.exports['./preset-skill'], './src/preset-skill.js')
})

// ---------- tool provider(src/preset-tool.js) ----------

const NOW = new Date('2026-10-31T15:00:00+08:00')

function seedState() {
  const state = buildSeed(NOW)
  applyOps(state, [{ op: 'add_capsule', name: '选题堆', itemIds: ['seed_1', 'seed_2'] }])
  return state
}

/** 假 ctx:tools 记录注册,writingDesk 返回给定 desk(与真实宿主一样经服务解析)。 */
function toolContext(desk, extra = {}) {
  const registered = []
  const ctx = {
    get: name => (name === 'writingDesk' ? desk : extra[name]),
    tools: { register: definition => registered.push(definition) },
  }
  return { ctx, registered }
}

test('tool provider 挂到 ctx.tools,注册读写、沉淀与材料五个工具', () => {
  const { ctx, registered } = toolContext({ store: {} })
  tools.apply(ctx)
  assert.deepEqual(registered.map(row => row.name), ['writing_desk_read', 'writing_desk_write', 'writing_desk_add_rule', 'writing_desk_add_style', 'writing_desk_style_material'])
  for (const tool of registered) {
    assert.ok(typeof tool.description === 'string' && tool.description, '模型要能看到用途描述')
    assert.ok(tool.output && tool.output.schema && typeof tool.output.render === 'function', '注册契约:output { schema, render }')
    assert.equal(typeof tool.execute, 'function')
    assert.ok(tool.parameters && typeof tool.parameters === 'object')
  }
  // 插件本体是 preset 子项:inject 依赖 tools 与 writingDesk 服务,名字与 patch 子项 id 一致
  assert.deepEqual(tools.inject, ['tools', 'writingDesk'])
  assert.equal(tools.name, 'writing-desk-tools')
  // 旧的一键成稿工具不回来了:成稿发生在会话里,不再触发插件内置流水线
  assert.ok(!registered.some(row => row.name === 'writing_desk_produce'))
})

test('writing_desk_read:按 ID 与胶囊取全文,按 query 找相关,输出有界', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-tools-'))
  try {
    const store = new Store(dir)
    await store.read()
    await store.mutate('预置', draft => { applyOps(draft, [{ op: 'add_capsule', name: '选题堆', itemIds: ['seed_1', 'seed_2'] }]); return draft })
    const { ctx, registered } = toolContext({ store })
    tools.apply(ctx)
    const read = registered.find(row => row.name === 'writing_desk_read')
    // 按 ID 读全文,胶囊展开并带成员数;seed_1 已在胶囊里,归一去重后是两条
    const full = await read.execute({ itemIds: ['seed_1'], capsuleIds: [(await store.read()).capsules[0].id] })
    assert.equal(full.total, 2)
    assert.equal(full.items[0].id, 'seed_1')
    assert.ok(full.items[0].title)
    assert.deepEqual(full.capsules, [{ id: full.capsules[0].id, name: '选题堆', memberCount: 2 }])
    // query 模式:按标题找,带摘要
    const found = await read.execute({ query: 'AI' })
    assert.ok(found.total >= 1)
    assert.ok(found.items.every(row => row.id))
    // 空输入直接报错
    await assert.rejects(read.execute({}), /给 itemIds/)
    await assert.rejects(read.execute({ itemIds: ['missing'] }), /没有可用的灵感/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('writing_desk_write:字段写回作品,rev 前进;冲突被拦下时错误里说清去哪裁决', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-tools-'))
  try {
    const store = new Store(dir)
    await store.read()
    const { ctx, registered } = toolContext({ store })
    tools.apply(ctx)
    const write = registered.find(row => row.name === 'writing_desk_write')
    const read = registered.find(row => row.name === 'writing_desk_read')
    // 先点成稿:作品是第一实体(ADR 0013),之后所有写回都落在作品上
    const created = await store.mutate('开始成稿', draft => applyOps(draft, [{ op: 'create_work', itemIds: ['seed_1'] }]))
    const workId = created.receipts[0].target
    // 首次写回也要用读到的基线，不推断为当前版本。
    const initial = await read.execute({ workIds: [workId] })
    const first = await write.execute({ workId, rev: initial.works[0].rev, title: '初稿标题', article: '# 初稿\n\n正文', intent: { purpose: '种草', status: 'confirmed' } })
    assert.equal(first.written, true)
    assert.equal(first.rev, 1)
    let state = await store.read()
    let work = state.works.find(row => row.id === workId)
    assert.equal(work.current.article, '# 初稿\n\n正文')
    assert.equal(work.current.intent.purpose, '种草')
    assert.equal(workState(work), 'draft')
    // 拿着旧 rev 再写回:409,错误说清去作品编辑器裁决
    await assert.rejects(write.execute({ workId, rev: 0, article: '会话新版' }), /在别处更新过/)
    state = await store.read()
    assert.equal(state.works.find(row => row.id === workId).current.article, '# 初稿\n\n正文', '被拦下的写回不落库')
    // 读一次拿到 rev 与当前稿概要(write 可写的字段都在,正文只给预览),按读到的 rev 续写就通过
    const fresh = await read.execute({ workIds: [workId] })
    assert.equal(fresh.works[0].rev, 1)
    assert.equal(fresh.works[0].title, '初稿标题')
    assert.equal(fresh.works[0].existingDraft.text, '# 初稿\n\n正文')
    assert.equal(fresh.items.length, 0)
    const second = await write.execute({ workId, rev: fresh.works[0].rev, article: '定稿正文' })
    assert.equal(second.rev, 2)
    // 用户在编辑器改过之后,会话按 read 拿基线再写:旧 rev 仍被拦下——闸门没有首写豁免(ADR 0008)
    await store.mutate('人工改稿', draft => applyOps(draft, [{ op: 'update_work', id: workId, title: '人工标题' }]))
    const afterEdit = await read.execute({ workIds: [workId] })
    assert.equal(afterEdit.works[0].rev, 3)
    assert.equal(afterEdit.works[0].title, '人工标题')
    await assert.rejects(write.execute({ workId, rev: 2, article: '又写一版' }), /在别处更新过/)
    // 没有字段直接报错
    await assert.rejects(write.execute({ workId }), /至少给一个/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('writing_desk_style_material 现读创作对话,并说清哪篇只读到发布稿', async () => {
  const readable = {
    id: 'w1',
    current: { title: '第一篇', article: '发布稿正文', rev: 2 },
    published: { title: '第一篇', article: '发布稿正文' },
    publication: { status: 'published' },
    sessionIds: ['s1'],
  }
  const onlyDraft = {
    id: 'w2',
    current: { title: '第二篇', article: '第二篇正文', rev: 1 },
    publication: { status: 'draft' },
    sessionIds: [],
  }
  const blank = { id: 'w3', current: { title: '空稿', article: '   ', rev: 1 }, sessionIds: [] }
  const state = { works: [readable, onlyDraft, blank], styles: [], skills: [] }
  const asked = []
  const { ctx, registered } = toolContext(
    { store: { read: async () => state, mutate: async (label, fn) => fn(state) } },
    { sessionQuery: { readSession: async (id) => { asked.push(id); return { events: [{ type: 'user/message', data: { content: [{ type: 'text', text: '开头太慢了' }] } }] } } } },
  )
  tools.apply(ctx)
  const material = registered.find(row => row.name === 'writing_desk_style_material')
  const out = await material.execute({ workIds: ['w1', 'w2'] })
  assert.deepEqual(asked, ['s1'], '只按登记过的会话号现读;没有会话的作品不发请求')
  assert.match(out.material, /第一篇/)
  assert.match(out.material, /【用户】\n开头太慢了/)
  assert.match(out.material, /<material>/)
  assert.equal(out.missing.length, 1)
  assert.equal(out.missing[0].title, '第二篇')
  assert.match(out.missing[0].reason, /没有登记创作会话/)
  assert.match(material.output.render({}, out)[0].text, /《第二篇》只读到发布稿/)
  // 读过材料就登记(ADR 0029):勾选列表据此把这两篇移出新样本
  assert.ok(readable.distilledAt && onlyDraft.distilledAt, '读过的作品落上提炼标记')
  assert.equal(blank.distilledAt, undefined, '没参与提炼的作品不标')

  await assert.rejects(material.execute({ workIds: [] }), /至少给一个/)
  await assert.rejects(material.execute({ workIds: ['nope'] }), /不在工作台里/)
  await assert.rejects(material.execute({ workIds: ['w3'] }), /还没有正文/)
})

test('writing_desk_add_rule 以 proposed 落库等确认;add_style 默认设为当前,activate=false 只写候选', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-tools-'))
  try {
    const store = new Store(dir)
    await store.read()
    const { ctx, registered } = toolContext({ store })
    tools.apply(ctx)
    const addRule = registered.find(row => row.name === 'writing_desk_add_rule')
    const addStyle = registered.find(row => row.name === 'writing_desk_add_style')
    await addRule.execute({
      name: '初稿写短些',
      rule: '以后每篇都把初稿删到六成,再补细节。',
      observation: '你在 4 篇里都把初稿删到六成。',
      evidence: '《甲》发布稿:删到六成;《乙》创作对话:再紧凑一点',
      support: 4,
    })
    let state = await store.read()
    const skill = state.skills.find(row => row.name === '初稿写短些')
    assert.equal(skill.status, 'proposed', '提案等用户确认,不直接生效')
    assert.equal(skill.origin, 'distilled', '从作品提炼的提案记来源')
    assert.equal(skill.observation, '你在 4 篇里都把初稿删到六成。')
    assert.match(skill.evidence, /《甲》.*《乙》/, '证据链可放宽到两处原文')
    assert.equal(skill.support, 4, '样本数只进账本,不进正文')
    assert.equal(skill.kind, undefined, '不再分硬规则/软范式')
    assert.equal(skill.confidence, undefined, '不再记置信度')
    // 名字与正文缺一不可
    await assert.rejects(addRule.execute({ name: '只有名字' }), /名字和正文/)
    // support 越界夹成非负整数;kind/confidence 这些旧参数不再存在
    assert.equal((await addRule.execute({ name: '越界样本数', rule: 'x', support: 3.7 })).proposed, true)
    assert.equal((await addRule.execute({ name: '负样本数', rule: 'y', support: -2 })).proposed, true)
    state = await store.read()
    assert.equal(state.skills.find(row => row.name === '越界样本数').support, 3)
    assert.equal(state.skills.find(row => row.name === '负样本数').support, 0)
    await addStyle.execute({ name: '测试腔', summary: '短句、说人话', tone: '克制', words: ['那天', 3] })
    state = await store.read()
    const style = state.styles.find(row => row.name === '测试腔')
    assert.deepEqual(style.words, ['那天'])
    assert.equal(state.activeStyleId, style.id, '写完设为当前风格')
    // 从作品学习的候选卡:只写入,不替用户切换当前风格
    await addStyle.execute({ name: '候选腔', summary: '待确认', activate: false })
    state = await store.read()
    assert.ok(state.styles.some(row => row.name === '候选腔'))
    assert.equal(state.activeStyleId, style.id, 'activate=false 不切换当前风格')
    // 迭代一张已有卡(ADR 0029):给 styleId 就就地改,不新建;没写的字段保持原样
    const before = state.styles.length
    const iterated = await addStyle.execute({ styleId: style.id, words: ['那天', '说白了'] })
    state = await store.read()
    assert.equal(iterated.styleId, style.id)
    assert.equal(iterated.updated, true)
    assert.equal(iterated.activated, false, '迭代默认不切换当前风格')
    assert.equal(state.styles.length, before, '没有另起一张')
    assert.deepEqual(state.styles.find(row => row.id === style.id).words, ['那天', '说白了'], '新证据补进常用词')
    assert.equal(state.styles.find(row => row.id === style.id).tone, '克制', '没写到的字段留原样')
    assert.equal(state.styles.find(row => row.id === style.id).name, '测试腔', '不传名字就沿用卡上的')
    await assert.rejects(addStyle.execute({ styleId: 'st_nope' }), /找不到风格卡/)
    await assert.rejects(addStyle.execute({}), /风格需要名字/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

// ---------- skill provider(src/preset-skill.js) ----------

/** 假 ctx:skills 记录 registerProvider 注册的 provider(writingDesk 同上)。 */
function skillContext(desk) {
  const providers = []
  const ctx = {
    get: name => (name === 'writingDesk' ? desk : undefined),
    skills: { registerProvider: create => providers.push(create({ signal: new AbortController().signal, invalidate() {} })) },
  }
  return { ctx, providers }
}

/** 带风格卡与规则的领域状态:一条生效、一条示例、一条提议(只有生效的进 skill)。 */
function styledState() {
  const state = seedState()
  applyOps(state, [{ op: 'add_style', name: '测试腔', summary: '短句、说人话', tone: '克制', avoid: ['陈词滥调'] }])
  // add_style 把新卡插到最前;set_style 的 id 必须等它跑完再取
  applyOps(state, [{ op: 'set_style', id: state.styles[0].id }])
  applyOps(state, [
    { op: 'add_skill', name: '首发平台', rule: '同一选题优先在一个平台首发。', status: 'active', evidence: '数据复盘' },
    { op: 'add_skill', name: '示例规则', rule: '示例不算风格。', status: 'active' },
    { op: 'add_skill', name: '还在提议', rule: '用户没确认的不算。', status: 'proposed' },
  ])
  const sample = state.skills.find(row => row.name === '示例规则')
  if (sample) sample.sample = true
  return state
}

test('skill provider 注册一次,给出 rules、craft 与 distill 三个候选', async () => {
  const { ctx, providers } = skillContext({ store: { read: async () => seedState() } })
  skills.apply(ctx)
  assert.equal(providers.length, 1)
  const provider = providers[0]
  assert.equal(provider.name, 'writing-desk')
  assert.equal(typeof provider.list, 'function')
  assert.equal(typeof provider.get, 'function')
  assert.deepEqual(skills.inject, ['skills', 'writingDesk'])
  assert.equal(skills.name, 'writing-desk-rules')
  const candidates = await provider.list({})
  assert.deepEqual(candidates.map(row => row.name), ['writing-desk-rules', 'writing-desk-craft', 'writing-desk-distill'])
  for (const candidate of candidates) {
    assert.ok(candidate.description)
    assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
    assert.equal(candidate.source, 'custom')
    assert.equal(candidate.provider, 'writing-desk')
  }
  // 未知候选返回 undefined,不硬塞内容
  assert.equal(await provider.get({ name: 'nope' }, {}), undefined)
})

test('rules skill get 读出实时规则与风格;示例与未确认的提议不进', async () => {
  const state = styledState()
  const { ctx, providers } = skillContext({ store: { read: async () => state } })
  skills.apply(ctx)
  const [provider] = providers
  const [candidate] = await provider.list({})
  const definition = await provider.get(candidate, {})
  assert.ok(definition && typeof definition.content === 'string')
  assert.match(definition.content, /测试腔/)
  assert.match(definition.content, /短句、说人话/)
  assert.match(definition.content, /同一选题优先在一个平台首发。/)
  assert.doesNotMatch(definition.content, /示例不算风格/)
  assert.doesNotMatch(definition.content, /用户没确认的不算/)
  // 规则只上散文:名字 + 规则句,依据、样本数、置信度都不进正文
  assert.match(definition.content, /- \*\*首发平台\*\*:同一选题优先在一个平台首发。/)
  assert.match(definition.content, /怎么用这些规则/)
  assert.match(definition.content, /这份正文是你自己确认过的写法/)
  assert.match(definition.content, /和本篇意图单冲突时,以意图单为准/)
  assert.doesNotMatch(definition.content, /依据|置信度|硬规则|软范式|数据复盘/)
  // 规则是 get 时实时读的:写入新规则后,同一个 provider 立刻给出新正文
  applyOps(state, [{ op: 'add_skill', name: '新规则', rule: '标题要有动词。', status: 'active', origin: 'distilled', observation: '你在 2 篇里标题都用了动词。', evidence: '《甲》发布稿:第一句;《乙》发布稿:第二句', support: 2 }])
  const fresh = await provider.get(candidate, {})
  assert.match(fresh.content, /- \*\*新规则\*\*:标题要有动词。/)
  assert.doesNotMatch(fresh.content, /《甲》发布稿:第一句/)
})

test('rules skill get 读文件真源:外部直接改 SKILL.md 后创作会话立刻看到', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-skill-'))
  try {
    const store = new Store(dir)
    await store.read()
    await store.mutate('落规则', draft => {
      applyOps(draft, [{ op: 'add_skill', name: '首发平台', rule: '同一选题优先在一个平台首发。', status: 'active' }])
      return draft
    })
    const { ctx, providers } = skillContext({ store })
    skills.apply(ctx)
    const [provider] = providers
    const [candidate] = await provider.list({})
    assert.match((await provider.get(candidate, {})).content, /同一选题优先在一个平台首发。/)
    // 用户在编辑器外直接改 md,工具契约没动,但创作会话下一次 get 就读到新正文
    const file = join(dir, 'skills', 'writing-desk-voice', 'SKILL.md')
    const before = await readFile(file, 'utf8')
    await writeFile(file, before.replace('同一选题优先在一个平台首发。', '外部改过的规则。'))
    const fresh = await provider.get(candidate, {})
    assert.match(fresh.content, /外部改过的规则。/)
    assert.doesNotMatch(fresh.content, /同一选题优先在一个平台首发。/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('rules skill 没有风格与规则时仍在,正文说明去哪里沉淀', async () => {
  const state = seedState()
  const { ctx, providers } = skillContext({ store: { read: async () => state } })
  skills.apply(ctx)
  const [provider] = providers
  const [candidate] = await provider.list({})
  const empty = await provider.get(candidate, {})
  assert.ok(empty.content)
  assert.match(empty.content, /工作台|风格|规则/)
  assert.doesNotMatch(empty.content, /必须遵守的规则/)
})

test('craft skill 是静态写作法:意图单、声纹双向清单、审读双轴、润色四遍都在', async () => {
  const { ctx, providers } = skillContext({ store: { read: async () => seedState() } })
  skills.apply(ctx)
  const [provider] = providers
  const [, craft] = await provider.list({})
  assert.equal(craft.name, 'writing-desk-craft')
  const definition = await provider.get(craft, {})
  assert.match(definition.content, /意图单/)
  assert.match(definition.content, /活人感/)
  assert.match(definition.content, /Standards 轴|Standards/)
  assert.match(definition.content, /Intent 轴|Intent/)
  assert.match(definition.content, /停下/)
  assert.match(definition.content, /小红书/)
  assert.match(definition.content, /公众号/)
  assert.match(definition.content, /知乎/)
  // 人工闸门是 leading word:每阶段停等确认,正向陈述而非禁令
  assert.match(definition.content, /人工闸门/)
})

// ---------- host 半片接线(src/host.js) ----------

test('host 半片发布 writingDesk 服务,preset 子插件经它拿到同一份 Store', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-desk-host-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  try {
    let handler
    const services = new Map([['connection', { requestRejection: () => undefined }]])
    const ctx = {
      get: name => services.get(name),
      provide: (name, value) => services.set(name, value),
      effect: (fn, name) => { if (name?.includes('routes')) fn() },
      webServer: { register(options) { handler = options.handler } },
    }
    hostPlugin.apply(ctx)
    const desk = ctx.get('writingDesk')
    assert.ok(desk, 'apply 之后必须已经 provide writingDesk 服务')
    assert.equal(typeof desk.store.read, 'function')
    desk.settings.read = async () => ({ language: 'en', accountName: 'registry fixture' })
    let response
    await handler({ url: '/writing-desk/settings', method: 'GET', headers: {} }, { setHeader() {}, end(body) { response = JSON.parse(body) } })
    assert.equal(response.accountName, 'registry fixture', '页面路由使用注册表里的同一份服务')
    assert.equal(desk.producer, undefined, '内置流水线退役,不再有 producer')
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(dir, { recursive: true, force: true })
  }
})

test('host 没有 provide 时在注册路由和定时器前失败', () => {
  let effects = 0
  assert.throws(() => hostPlugin.apply({ effect() { effects++ } }), /writingDesk.*ctx\.provide/)
  assert.equal(effects, 0)
})

test('全局半片不引创作模式的 provider 模块(不污染全局作用域)', () => {
  const host = read('src/host.js')
  assert.doesNotMatch(host, /preset-tool|preset-skill|writing_desk_produce/, 'host.js 不得 import 或注册创作模式 provider')
  // 浏览器半片同样不该碰它们:provider 只经 patch 子项在宿主进程加载
  for (const file of readdirSync(new URL('../client/', import.meta.url))) {
    if (!file.endsWith('.jsx') && !file.endsWith('.js')) continue
    const source = readFileSync(new URL(`../client/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /preset-tool|preset-skill/, `client/${file} 引用了创作模式 provider`)
  }
})
