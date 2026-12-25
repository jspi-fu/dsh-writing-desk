import { currentLang, normalizeLang, tr } from './i18n.js'
import { buildDemo } from './demo.js'
import { DEFAULT_STYLE_ID, presetText, seedPresets } from './style-presets.js'
import { isUsed, makeWork } from './work.js'

const A = name => `/writing-desk/assets/${name}`

const LEGACY_PLATFORMS = { 公众号: 'weixin', 小红书: 'xiaohongshu', 知乎: 'zhihu' }

function platformId(value) {
  return LEGACY_PLATFORMS[value] ?? value
}

const RAW = [
  { k: 'note', t: '发布前 10 分钟检查清单', b: '标题有没有动词；前三秒说人话；封面手机上看得清；结尾只留一个行动。', tags: ['工作流'], a: 'list', p: ['creator'], day: -2, pf: 'xiaohongshu', src: '自用清单' },
  { k: 'image', img: ['hills', 900, 620], t: '普通人第一次用 AI 做出能赚钱的东西，到底卡在哪', b: '不是不会提示词，是不知道第一个可以卖的东西长什么样。把这一步拆成三张图。', tags: ['AI', '变现'], a: 'case', p: ['newbie'], day: 0, src: '路上想到' },
  { k: 'web', img: ['topo', 720, 720], t: '一份给独立开发者的定价地图', b: '把 40 个独立产品的定价页放在一张地形图上，高地与洼地一目了然。', tags: ['独立开发', '定价'], a: 'data', p: ['indie'], day: -1, url: 'https://example.com/pricing-map', src: 'example.com' },
  { k: 'image', img: ['facade', 720, 940], t: '老城立面：被时间改写的设计系统', b: '每一扇窗都是后来者的补丁。用来讲软件的技术债，再合适不过。', tags: ['设计', '隐喻'], a: 'analogy', p: ['creator'], day: -2, src: '街拍' },
  { k: 'quote', t: '好的选题不是想出来的，是被你反复抱怨出来的。', b: '把一周的吐槽记下来，重复三次以上的就是选题。', tags: ['方法论'], a: 'opinion', p: ['creator'], day: 0, src: '读书笔记' },
]

const RAW_EN = [
  ['A 10-minute checklist before you hit publish', 'Does the title have a verb? Are the first three seconds plain English? Is the cover readable on a phone? Does the ending ask for just one thing?', ['Workflow'], 'My own checklist'],
  ['Why your first AI side project never makes a dollar', 'It\'s not the prompts. It\'s not knowing what your first sellable thing should look like. Break that step down in three images.', ['AI', 'Monetization'], 'Thought on a walk'],
  ['A pricing map for indie developers', 'Forty indie pricing pages on one topographic map, so the peaks and valleys jump out.', ['Indie hacking', 'Pricing'], 'example.com'],
  ['Old facades: a design system rewritten by time', 'Every window is a patch from whoever came later. A perfect way to talk about tech debt.', ['Design', 'Metaphor'], 'Street photo'],
  ['Good topics aren\'t dreamed up. They\'re the things you keep complaining about.', 'Log a week of complaints. Anything that comes up three times is a topic.', ['Method'], 'Reading notes'],
]

const ANGLES = [
  ['case', '真实案例', '一个人做了什么，结果如何', '从一个具体的人和具体的数字切入，再抽象方法。'],
  ['opinion', '反常识观点', '大家都说 A，但其实是 B', '先摆出普遍看法，再用证据推翻它，结尾留下讨论点。'],
  ['explain', '三十秒讲明白', '用一句人话讲清一个概念', '只用一个类比，不出现术语，让外行能复述。'],
  ['data', '数据实验', '我测了 N 次，结果是', '给出样本量、过程与反直觉结论，附上可复现方法。'],
  ['analogy', '跨界类比', '这件事和 X 其实是一回事', '用跨领域的画面重新解释老问题。'],
  ['list', '清单收藏', '存下来，用得上', '结构清晰、可以直接照做，适合收藏传播。'],
  ['story', '第一人称故事', '那天我差点放弃', '有场景、有转折、有情绪，技术点到为止。'],
  ['qa', '评论区回答', '你们问得最多的问题', '直接回答真实问题，把读者的原话放进标题。'],
]

const ANGLES_EN = {
  case: ['Real case', 'What one person did, and how it went', 'Start from a specific person and specific numbers, then pull out the method.'],
  opinion: ['Contrarian take', 'Everyone says A. It\'s actually B.', 'Lay out the common view, knock it down with evidence, and end on a question worth discussing.'],
  explain: ['30-second explainer', 'One plain sentence that makes a concept click', 'One analogy, no jargon, so an outsider could explain it back.'],
  data: ['Data experiment', 'I tested it N times. Here\'s what happened.', 'Give the sample size, the process and the counterintuitive result, plus a way to reproduce it.'],
  analogy: ['Cross-domain analogy', 'This is really the same thing as X', 'Re-explain an old problem with a picture from another field.'],
  list: ['Save-worthy list', 'Save this, you\'ll need it', 'Clear structure people can follow as is. Built to be saved and shared.'],
  story: ['First-person story', 'The day I almost quit', 'A scene, a turn and real feeling. Keep the tech light.'],
  qa: ['Answering comments', 'The questions you ask most', 'Answer real questions directly and put readers\' own words in the title.'],
}

const PEOPLE = [
  ['newbie', '想入门的小林', '目标读者', '25–32 岁，上班族，想用 AI 提效或做副业，但怕被术语吓退。', ['怕术语', '想要第一步', '刷短视频'], 0],
  ['creator', '自媒体同行阿澈', '目标读者', '已有数千粉，关心选题、封面和流程，愿意为方法论付费。', ['方法控', '爱收藏', '看数据'], 1],
  ['indie', '独立开发者老周', '目标读者', '能写代码，缺增长和定价经验，喜欢看真实收入复盘。', ['重真实', '讨厌鸡汤', '长文读者'], 2],
  ['editor', '剪辑搭子小满', '协作者', '负责短视频剪辑和封面，周二、周四有空档。', ['剪辑', '封面'], 3],
]

const PEOPLE_EN = {
  newbie: ['Lena, curious beginner', 'Target reader', '25 to 32, office job, wants AI to save time or start a side project, but gets scared off by jargon.', ['Jargon-shy', 'Wants a first step', 'Watches short videos']],
  creator: ['Alex, fellow creator', 'Target reader', 'A few thousand followers. Cares about topics, covers and workflow, and will pay for a good method.', ['Method nerd', 'Saves everything', 'Checks the numbers']],
  indie: ['Sam, indie developer', 'Target reader', 'Can code, but short on growth and pricing experience. Loves honest revenue breakdowns.', ['Wants the real story', 'Hates fluff', 'Long-form reader']],
  editor: ['Maya, editing partner', 'Collaborator', 'Handles short-video edits and covers. Free on Tuesdays and Thursdays.', ['Editing', 'Covers']],
}

const SKILLS = [
  ['开头先给数字', '开头 50 字内出现一个具体数字或结果，不做背景铺垫。', '示例：来自 3 篇高阅读内容', 'active'],
  ['一篇只讲一件事', '删掉所有不服务于核心观点的段落，宁可拆成系列。', '示例：你在 2 篇草稿里都这样改过', 'active'],
  ['标题里写读者原话', '从评论区摘原句放进标题，比自己概括的点击更高。', '示例：待更多数据确认', 'proposed'],
]

const SKILLS_EN = [
  ['Lead with a number', 'Put a concrete number or result in the first 50 words. No warm-up.', 'Example: from 3 high-performing posts'],
  ['One piece, one point', 'Cut every paragraph that doesn\'t serve the main point. Split it into a series if you have to.', 'Example: you made this edit in 2 drafts'],
  ['Use readers\' words in the title', 'Lift exact phrases from the comments into the title. They get more clicks than your own summary.', 'Example: needs more data to confirm'],
]

function migrateWorks(state) {
  const hasText = value => typeof value === 'string' && value.trim().length > 0
  const works = []
  for (const item of state.items ?? []) {
    const production = item.production
    if (!production || typeof production !== 'object' || !hasText(production.article)) continue
    const current = {
      title: production.title ?? '',
      coverText: production.coverText ?? '',
      article: production.article ?? '',
      ...(production.cover?.src ? { cover: production.cover } : {}),
      ...(Array.isArray(production.images) && production.images.length ? { images: production.images } : {}),
      ...(production.intent ? { intent: production.intent } : {}),
      ...(production.review ? { review: production.review } : {}),
      rev: production.rev ?? 1,
    }
    const dispatches = Array.isArray(item.dispatches) ? item.dispatches.slice(-20) : []
    const okDispatch = dispatches.find(row => row?.ok === true)
    const published = item.status === 'published' || Boolean(item.publishedAt)
    const capsuleIds = (state.capsules ?? []).filter(capsule => (capsule.itemIds ?? []).includes(item.id)).map(capsule => capsule.id)
    const work = makeWork({
      id: `w_migrated_${item.id}`,
      sourceItemIds: [item.id],
      sourceCapsuleIds: capsuleIds,
      sourceSnapshot: [{ itemId: item.id, title: item.title ?? '', kind: item.kind ?? 'note' }],
      current,
      publication: {
        status: published || okDispatch ? 'published' : 'draft',
        ...(published && item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        ...(dispatches.length ? { dispatches } : {}),
      },
      createdAt: production.startedAt ?? item.createdAt ?? new Date().toISOString(),
      updatedAt: production.finishedAt ?? item.createdAt ?? new Date().toISOString(),
    })
    if (published) work.published = { ...current, publishedAt: item.publishedAt ?? null }
    works.push(work)
  }
  for (const item of state.items ?? []) {
    delete item.production
    delete item.dispatches
    delete item.publishedAt
    delete item.sentToSession
  }
  return works
}

function migrateCapsules(state) {
  const seen = new Set()
  for (const capsule of [...state.capsules]) {
    delete capsule.pos
    capsule.itemIds = capsule.itemIds.filter(id => {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    if (capsule.itemIds.length < 2) state.capsules = state.capsules.filter(row => row.id !== capsule.id)
  }
  for (const item of state.items) delete item.pos
}

const V1_COLLECTIONS = ['cards', 'works', 'boxes', 'copies', 'drafts', 'mergeRecords', 'upgradeIntents', 'undoHistory', 'actions', 'templates']

function unsupported(field) {
  throw new Error(tr('无法安全迁移旧档（{field}）。原文件未改动，请先备份 state.json，再用旧版导出或手动迁移。', { field }))
}

function v1Rows(rows, collection, fields, convert) {
  const ids = new Set()
  return (rows ?? []).map((row, index) => {
    const path = `${collection}[${index}]`
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id)) unsupported(`${path}.id`)
    ids.add(row.id)
    for (const [key, value] of Object.entries(row)) {
      if (!fields.includes(key)) unsupported(`${path}.${key}`)
      const valid = key === 'tags' || key === 'sourceCardIds'
        ? Array.isArray(value) && value.every(s => typeof s === 'string')
        : typeof value === 'string'
      if (!valid) unsupported(`${path}.${key}`)
    }
    const bodies = ['body', 'content', 'article', 'text'].filter(key => Object.hasOwn(row, key)).map(key => row[key])
    if ((!bodies.length && typeof row.title !== 'string') || new Set(bodies).size > 1) unsupported(path)
    return convert(row, bodies[0] ?? '')
  })
}

/** 只迁有清晰对应关系的 v1 文本卡片/作品；不猜测其余集合的含义。 */
function migrateV1(state) {
  if (state?.version !== 1 || (!Array.isArray(state.cards) && !Array.isArray(state.works))) unsupported('version/cards/works')
  for (const [key, value] of Object.entries(state)) {
    if (key === 'version' || (key === 'updatedAt' && typeof value === 'string')) continue
    if (!V1_COLLECTIONS.includes(key) || !Array.isArray(value) || (value.length && key !== 'cards' && key !== 'works')) unsupported(key)
  }
  if (!state.cards?.length && !state.works?.length) return buildSeed(new Date())
  const date = state.updatedAt ?? new Date().toISOString()
  const common = ['id', 'title', 'body', 'content', 'text', 'createdAt', 'updatedAt']
  const items = v1Rows(state.cards, 'cards', [...common, 'kind', 'source', 'url', 'tags'], (row, body) => ({
    id: row.id, kind: row.kind ?? 'note', title: row.title ?? '', body, tags: row.tags ?? [], status: 'idea',
    source: row.source ?? '', url: row.url ?? null, scheduledAt: null, angleId: null, personaIds: [], media: null,
    createdAt: row.createdAt ?? date, ...(row.updatedAt !== undefined ? { updatedAt: row.updatedAt } : {}),
  }))
  const byId = new Map(items.map(item => [item.id, item]))
  const works = v1Rows(state.works, 'works', [...common, 'article', 'sourceCardIds'], (row, article) => {
    const sources = (row.sourceCardIds ?? []).map(id => byId.get(id)).filter(Boolean)
    return makeWork({ id: row.id, current: { title: row.title ?? '', article }, sourceItemIds: row.sourceCardIds,
      sourceSnapshot: sources.map(item => ({ itemId: item.id, title: item.title, kind: item.kind })),
      createdAt: row.createdAt ?? date, updatedAt: row.updatedAt ?? row.createdAt ?? date })
  })
  return { version: 1, items, works, capsules: [], people: [], angles: [], skills: [], styles: seedPresets(), styleProposals: {},
    activeStyleId: DEFAULT_STYLE_ID, siteIcons: {}, knownSites: [], sampleCleared: true, sampleScheduleReset: true, sampleLang: currentLang() }
}

function normalizeStyles(state) {
  if (!Array.isArray(state.styles)) state.styles = seedPresets(state.sampleLang)
  state.styles = (state.styles ?? []).filter(row => row && row.legacy !== true && !String(row.id).startsWith('seed_style_'))
  for (const row of state.styles) delete row.legacy
  if (state.styles.length && !state.styles.some(row => row.id === state.activeStyleId)) {
    state.activeStyleId = state.styles.some(row => row.id === DEFAULT_STYLE_ID) ? DEFAULT_STYLE_ID : state.styles[0]?.id ?? null
  }
  delete state.presetVersion
}

export function migrateState(state) {
  if (!Array.isArray(state?.items)) return migrateV1(state)
  if (state.version !== undefined && state.version !== 1) unsupported('version')
  for (const item of state.items) {
    delete item.drafts
    delete item.autoProduce
    delete item.autoDispatch
    if (item.platform !== undefined) item.platform = platformId(item.platform)
  }
  if (state.activeStyleId === undefined) state.activeStyleId = DEFAULT_STYLE_ID
  if (!Array.isArray(state.capsules)) state.capsules = []
  migrateCapsules(state)
  if (!Array.isArray(state.works)) state.works = []
  if (state.items.some(row => row.production)) {
    const existing = new Set(state.works.map(row => row.id))
    state.works = [...migrateWorks(state).filter(row => !existing.has(row.id)), ...state.works]
  }
  for (const work of state.works) {
    if (work?.publication?.status === 'submitted') work.publication.status = 'published'
    if (!work.current || typeof work.current !== 'object' || Array.isArray(work.current)) work.current = { rev: 0, contentRev: 0 }
    if (!Number.isInteger(work.current.rev)) work.current.rev = 0
    if (!Number.isInteger(work.current.contentRev)) work.current.contentRev = work.current.rev
    if (!Array.isArray(work.sessionIds)) work.sessionIds = []
    if (!Array.isArray(work.draftSessionIds)) work.draftSessionIds = []
    if (!work.variants || typeof work.variants !== 'object' || Array.isArray(work.variants)) work.variants = {}
    for (const variant of Object.values(work.variants)) {
      if (!variant || typeof variant !== 'object' || Array.isArray(variant)) continue
      if (!variant.current || typeof variant.current !== 'object' || Array.isArray(variant.current)) variant.current = { rev: 0, contentRev: 0 }
      if (!Number.isInteger(variant.current.rev)) variant.current.rev = 0
      if (!Number.isInteger(variant.current.contentRev)) variant.current.contentRev = variant.current.rev
      if (!Array.isArray(variant.sessionIds)) variant.sessionIds = []
    }
  }
  if (!state.styleProposals || typeof state.styleProposals !== 'object' || Array.isArray(state.styleProposals)) state.styleProposals = {}
  if (state.sampleScheduleReset !== true) {
    for (const item of state.items) {
      if (item.sample !== true || isUsed(state, item.id)) continue
      item.status = 'idea'
      item.scheduledAt = null
      delete item.publishedAt
    }
    state.sampleScheduleReset = true
  }
  if (state.sampleLang === undefined) state.sampleLang = 'zh'
  if (state.sampleLang === 'en') stashChineseLeftovers(state)
  normalizeStyles(state)
  if (!state.siteIcons || typeof state.siteIcons !== 'object' || Array.isArray(state.siteIcons)) state.siteIcons = {}
  if (!Array.isArray(state.knownSites)) state.knownSites = []
  return state
}

function shift(base, days, hour = 10, minute = 0) {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

function mediaOf(row) {
  return row.img
    ? { src: A(`${row.img[0]}.jpg`), w: row.img[1], h: row.img[2] }
    : row.vid
      ? { src: A(`${row.vid[0]}.mp4`), poster: A(`${row.vid[0]}-poster.jpg`), w: row.vid[1], h: row.vid[2] }
      : null
}

const MEDIA_EN = { seed_7: 'poster-en', seed_20: 'emboss-en' }

export function buildSeed(now, lang = currentLang()) {
  const items = RAW.map((row, index) => {
    const id = `seed_${index + 1}`
    const media = mediaOf(row)
    const scheduled = id === 'seed_2'
      ? { scheduledAt: shift(now, 1, 20, 0), reminder: true, remindedAt: null }
      : { scheduledAt: null }
    return {
      id,
      kind: row.k,
      title: row.t,
      body: row.b,
      tags: row.tags,
      status: 'idea',
      angleId: null,
      personaIds: [],
      media,
      url: row.url ?? null,
      source: row.src,
      createdAt: shift(now, row.day, 9 + (index % 11), (index * 7) % 60),
      ...scheduled,
      platform: platformId(row.pf ?? null),
      sample: true,
    }
  })

  const demo = buildDemo(now, lang)
  for (const item of demo.items) item.platform = platformId(item.platform)
  const state = {
    version: 1,
    sampleCleared: false,
    sampleLang: 'zh',
    sampleScheduleReset: true,
    items,
    capsules: [{
      id: 'seed_capsule_1',
      name: '',
      itemIds: ['seed_4', 'seed_5'],
      createdAt: shift(now, -2, 9, 0),
      sample: true,
    }],
    works: demo.works,
    styleProposals: {},
    people: [],
    angles: [],
    skills: [],
    styles: seedPresets(),
    activeStyleId: DEFAULT_STYLE_ID,
    siteIcons: {},
    knownSites: [],
  }
  const localized = normalizeLang(lang) === 'en' ? localizeSamples(state, 'en') : state
  localized.capsules[0].name = localized.items.find(row => row.id === 'seed_4').title
  return localized
}

function textTables(lang) {
  const en = lang === 'en'
  return {
    items: Object.fromEntries(RAW.map((row, index) => {
      const id = `seed_${index + 1}`
      const [title, body, tags, source] = en ? RAW_EN[index] : [row.t, row.b, row.tags, row.src]
      if (!MEDIA_EN[id]) return [id, { title, body, tags, source }]
      const media = mediaOf(row)
      return [id, { title, body, tags, source, media: en ? { ...media, src: A(`${MEDIA_EN[id]}.jpg`) } : media }]
    })),
    people: Object.fromEntries(PEOPLE.map(([id, ...zh]) => {
      const [name, role, note, traits] = en ? PEOPLE_EN[id] : zh
      return [id, { name, role, note, traits }]
    })),
    angles: Object.fromEntries(ANGLES.map(([id, ...zh]) => {
      const [name, hook, prompt] = en ? ANGLES_EN[id] : zh
      return [id, { name, hook, prompt }]
    })),
    skills: Object.fromEntries(SKILLS.map(([name, rule, evidence], index) => [`seed_s_${index + 1}`, en ? { name: SKILLS_EN[index][0], rule: SKILLS_EN[index][1], evidence: SKILLS_EN[index][2] } : { name, rule, evidence }])),
  }
}

const TABLES = { zh: textTables('zh'), en: textTables('en') }

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function swapFields(row, original, target) {
  let changed = false
  for (const [field, value] of Object.entries(target)) {
    if (same(row[field], value)) continue
    if (!original.some(text => text && same(row[field], text[field]))) continue
    row[field] = structuredClone(value)
    changed = true
  }
  return changed
}

const ITEM_FIELDS = ['title', 'body', 'tags', 'source', 'media']

const CJK = /[\u4e00-\u9fff]/

function stashChineseLeftovers(state) {
  if (state.sampleCleared) return
  for (const row of state.items ?? []) {
    const text = row?.sample && !row.otherLang ? TABLES.en.items[row.id] : null
    if (text?.media && same(row.media, TABLES.zh.items[row.id].media)) row.media = structuredClone(text.media)
    if (!text || !ITEM_FIELDS.some(field => row[field] !== undefined && CJK.test(JSON.stringify(row[field])))) continue
    swapItem(row, 'zh', 'en', text)
  }
}

function swapItem(row, from, target, text) {
  if (from === target) {
    swapFields(row, [TABLES.zh.items[row.id], TABLES.en.items[row.id]], text)
    return
  }
  const saved = {}
  for (const field of ITEM_FIELDS) if (row[field] !== undefined) saved[field] = row[field]
  const stash = { ...(row.otherLang ?? {}), [from]: saved }
  const back = stash[target]
  delete stash[target]
  if (back) {
    for (const field of ITEM_FIELDS) {
      if (back[field] === undefined) delete row[field]
      else row[field] = back[field]
    }
  } else {
    Object.assign(row, structuredClone(text))
  }
  row.otherLang = stash
}

export function samplesNeedLocale(state, lang) {
  return (state?.sampleLang ?? 'zh') !== normalizeLang(lang)
}

export function localizeSamples(state, lang) {
  const target = normalizeLang(lang)
  const from = normalizeLang(state.sampleLang ?? 'zh')
  if (!state.sampleCleared) {
    for (const row of state.items ?? []) {
      const to = row?.sample ? TABLES[target].items[row.id] : null
      if (to) swapItem(row, from, target, to)
    }
    for (const key of ['people', 'angles', 'skills']) {
      for (const row of state[key] ?? []) {
        const to = row?.sample ? TABLES[target][key][row.id] : null
        if (to) swapFields(row, [TABLES.zh[key][row.id], TABLES.en[key][row.id]], to)
      }
    }
  }
  for (const row of state.styles ?? []) {
    if (!row?.preset) continue
    const to = presetText(row.id, target)
    if (to) swapFields(row, [presetText(row.id, 'zh'), presetText(row.id, 'en')], to)
  }
  state.sampleLang = target
  return state
}
