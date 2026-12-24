export const STYLE_TONES = [
  { id: 'tone-0', name: '暖橙', paper: '#f6e2d5' },
  { id: 'tone-1', name: '雾蓝', paper: '#dfe7fb' },
  { id: 'tone-2', name: '豆绿', paper: '#dcf0df' },
  { id: 'tone-3', name: '樱粉', paper: '#f6dfe9' },
  { id: 'tone-4', name: '麦黄', paper: '#efe9cf' },
  { id: 'tone-5', name: '雪青', paper: '#e6dff7' },
]

export const STYLE_TONE_IDS = STYLE_TONES.map(row => row.id)

export const DEFAULT_STYLE_ID = 'preset_deep_story'

export const PLATFORM_STYLE_PRESETS = [
  {
    id: 'deep_story', icon: 'pen', name: '深度叙事',
    platforms: ['weixin', 'sspai', 'yuque'],
    summary: '把一个具体的经历、观察或问题写成有画面、有判断的长文，让读者愿意读完并记住一个观点。',
    tone: '克制、有温度，不端着；允许不确定，但不含糊。',
    sentences: '长短句交替，段落有呼吸；关键判断单独成句。',
    opening: '从一个具体场景、动作或冲突开场，三句内让读者知道这篇在解决什么。',
    structure: '场景或问题 → 观察与证据 → 3–5 个层次 → 反例与边界 → 收束到一个可带走的判断。',
    words: ['我当时', '后来发现', '真正的问题是', '换句话说'],
    avoid: ['标题党', '空泛升华', '没有证据的断言', '堆砌形容词'],
    samples: ['那一刻我才发现，真正难的不是把事做完，而是承认自己一直在用错误的方式做。'],
  },
  {
    id: 'rational', icon: 'lightbulb', name: '理性论证',
    platforms: ['zhihu', 'woshipm', 'xueqiu'],
    summary: '先给结论，再用事实、案例和边界把结论撑住。',
    tone: '冷静、直接、承认不确定性。',
    sentences: '短句为主，结论句独立；术语第一次出现要解释。',
    opening: '第一段直接回答标题里的问题，给出结论和适用条件。',
    structure: '结论 → 3 个理由或证据 → 反方观点 → 边界 → 实践建议。',
    words: ['先说结论', '证据是', '反过来', '适用边界'],
    avoid: ['我觉得', '绝对', '鸡汤', '无来源数据'],
    samples: ['先说结论：这件事值得做，但只在你能持续拿到真实反馈的前提下成立。'],
  },
  {
    id: 'technical', icon: 'wrench', name: '技术教程',
    platforms: ['juejin', 'csdn', 'segmentfault', 'cnblogs', 'oschina', 'aliyun', '51cto', 'imooc'],
    summary: '让读者能按步骤复现，知道为什么这样做，以及会在哪里踩坑。',
    tone: '准确、耐心、不炫技；遇到版本差异直接说明。',
    sentences: '步骤句短，命令和代码单独成行；每步说清输入输出。',
    opening: '先给读者一张路线图：做完会得到什么，需要什么环境。',
    structure: '背景 → 环境与依赖 → 复现步骤 → 代码 → 验证 → 常见坑 → 小结。',
    words: ['先看效果', '环境是', '复现步骤', '注意版本', '踩坑'],
    avoid: ['省略关键步骤', '只贴代码不解释', '假设读者知道', '未验证的结论'],
    samples: ['先看效果：跑完这条命令，你会得到一个能直接打开的本地页面；下面从环境开始。'],
  },
  {
    id: 'news_brief', icon: 'newspaper', name: '资讯快稿',
    platforms: ['baijiahao', 'sohu', 'eastmoney'],
    summary: '用最短的篇幅把发生了什么、为什么重要、接下来看什么说清楚。',
    tone: '客观、快、少形容词；事实和观点分开。',
    sentences: '短句、倒金字塔；每段只放一个信息点。',
    opening: '第一句给最新事实或结论，第二句说影响。',
    structure: '导语 → 3–5 个关键事实 → 背景 → 影响或下一步 → 风险提示（财经）。',
    words: ['最新', '影响', '接下来', '值得注意的是'],
    avoid: ['旧闻新发', '标题党', '无来源', '投资建议'],
    samples: ['最新变化只有一句话：入口变短了，但推荐逻辑没变；对普通用户的影响比看起来小。'],
  },
  {
    id: 'community', icon: 'star', name: '社区人格',
    platforms: ['weibo', 'bilibili', 'douban'],
    summary: '像一个人在社区里说话：有观点、有身份感、有互动。',
    tone: '口语、松弛、有情绪但不失控；允许玩梗。',
    sentences: '短句、多换行；一段一个意思；适度表情。',
    opening: '第一句抛出观点、反差或问题，让人想接话。',
    structure: '观点 → 理由或经历 → 互动问题 → 轻收尾。',
    words: ['说真的', '我一开始也', '你们呢', '别急着'],
    avoid: ['公文腔', '说教', '过度营销', '长篇大论'],
    samples: ['说真的，我一开始也觉得这功能没啥用，直到它替我省掉了每天早上的十分钟。'],
  },
  {
    id: 'image_note', icon: 'image', name: '图片笔记',
    platforms: ['xiaohongshu'],
    summary: '封面负责点击，卡片负责收藏；一篇笔记只讲一个具体价值。',
    tone: '第一人称、口语、具体；不装专家。',
    sentences: '短句、分段；每张卡片只放一个信息点。',
    opening: '封面标题用人群加痛点加结果；正文第一句给具体场景。',
    structure: '封面钩子 → 痛点 → 3–5 个步骤或要点 → 总结 → 互动与标签。',
    words: ['我踩过的坑', '直接说结论', '照着做', '收藏'],
    avoid: ['公众号长句', '书面腔', '堆 emoji', '夸大效果'],
    samples: ['打工人周报救星：我以前每周五加班两小时，现在三步搞定，领导还以为我整理了思路。'],
  },
]

const PLATFORM_PRESET_EN = {
  deep_story: {
    name: 'Deep story',
    summary: 'Turn one concrete experience or question into a long piece with scenes and a judgment, so readers finish it and remember one point.',
    tone: 'Restrained and warm, never stiff. Uncertainty is allowed; vagueness is not.',
    sentences: 'Mix long and short sentences. Let paragraphs breathe. Put the key judgment on its own line.',
    opening: 'Open on a concrete scene, action or conflict, and say within three sentences what this piece solves.',
    structure: 'Scene or problem → observation and evidence → three to five layers → counterexample and boundary → one takeaway.',
    words: ['I was there', 'only later', 'the real problem is', 'in other words'],
    avoid: ['clickbait', 'empty uplift', 'claims without evidence', 'piles of adjectives'],
    samples: ['That was the moment I realized the hard part was not finishing. It was admitting I had been doing it wrong.'],
  },
  rational: {
    name: 'Rational argument',
    summary: 'Give the conclusion first, then support it with facts, cases and boundaries.',
    tone: 'Calm, direct, and honest about uncertainty.',
    sentences: 'Mostly short sentences. The conclusion stands alone. Explain a term the first time it appears.',
    opening: 'Answer the question in the first paragraph, with the conclusion and its conditions.',
    structure: 'Conclusion → three reasons or pieces of evidence → the opposing view → boundary → practical advice.',
    words: ['the short answer', 'the evidence is', 'on the other hand', 'where it applies'],
    avoid: ['I feel', 'always', 'motivational fluff', 'unsourced numbers'],
    samples: ['The short answer: it is worth doing, but only if you can keep getting real feedback.'],
  },
  technical: {
    name: 'Technical tutorial',
    summary: 'Let readers reproduce it step by step, understand why, and know where it breaks.',
    tone: 'Precise, patient, never showing off. State version differences plainly.',
    sentences: 'Short step sentences. Commands and code on their own lines. Say the input and output of each step.',
    opening: 'Give a route map: what they will get, and what environment they need.',
    structure: 'Background → environment and dependencies → steps → code → verification → pitfalls → summary.',
    words: ['first, the result', 'the environment is', 'reproduce', 'watch the version', 'pitfall'],
    avoid: ['skipping steps', 'code without explanation', 'assuming knowledge', 'unverified conclusions'],
    samples: ['First, the result: after this command you get a local page you can open. Start with the environment.'],
  },
  news_brief: {
    name: 'News brief',
    summary: 'Explain what happened, why it matters and what to watch next in as few words as possible.',
    tone: 'Objective, fast, few adjectives. Keep facts and opinions apart.',
    sentences: 'Short sentences, inverted pyramid. One information point per paragraph.',
    opening: 'First sentence gives the latest fact or conclusion; the second says the impact.',
    structure: 'Lead → three to five key facts → background → impact or next step → risk note for finance.',
    words: ['the latest', 'the impact', 'next', 'worth noting'],
    avoid: ['old news as new', 'clickbait', 'no source', 'investment advice'],
    samples: ['The latest change is one sentence: the entrance is shorter, but the recommendation logic has not changed.'],
  },
  community: {
    name: 'Community voice',
    summary: 'Talk like a person in a community: have a view, an identity and room for replies.',
    tone: 'Colloquial, relaxed, emotional without losing control. A little playfulness is fine.',
    sentences: 'Short lines and line breaks. One idea per paragraph. Light emoji.',
    opening: 'First line throws out an opinion, contrast or question that invites a reply.',
    structure: 'View → reason or experience → question to readers → light close.',
    words: ['honestly', 'I started out', 'what about you', 'hold on'],
    avoid: ['officialese', 'lecturing', 'hard selling', 'walls of text'],
    samples: ['Honestly, I thought this feature was useless until it saved me ten minutes every morning.'],
  },
  image_note: {
    name: 'Image note',
    summary: 'The cover earns the click and the cards earn the save; one note carries one concrete value.',
    tone: 'First person, spoken, concrete. Never pretend to be an expert.',
    sentences: 'Short sentences and sections. One information point per card.',
    opening: 'Cover title = audience + pain + result. First caption line gives a concrete scene.',
    structure: 'Cover hook → pain → three to five steps or points → summary → reply and tags.',
    words: ['the pit I fell into', 'the short answer', 'copy this', 'save it'],
    avoid: ['long WeChat sentences', 'bookish tone', 'emoji piles', 'exaggerated results'],
    samples: ['The weekly-report rescue: I used to spend two extra hours every Friday. Now it takes three steps.'],
  },
}

export const PRESET_TEXT_FIELDS = ['name', 'summary', 'tone', 'sentences', 'opening', 'structure', 'words', 'avoid', 'samples', 'source']

export function presetText(id, lang) {
  const key = String(id).replace(/^preset_/, '')
  const row = PLATFORM_STYLE_PRESETS.find(entry => entry.id === key)
  if (!row) return null
  const text = lang === 'en' ? { ...PLATFORM_PRESET_EN[key], source: 'Preset' } : { ...row, source: '预设' }
  return Object.fromEntries(PRESET_TEXT_FIELDS.map(field => [field, text[field]]))
}

const DATE = new Date(2026, 0, 1).toISOString()

export function seedPresets(lang = 'zh') {
  return PLATFORM_STYLE_PRESETS.map(row => ({ ...row, id: `preset_${row.id}`, source: '预设', preset: true, createdAt: DATE, ...(lang === 'en' ? presetText(row.id, 'en') : {}) }))
}
