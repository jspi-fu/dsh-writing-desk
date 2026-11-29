// 日格小纸条：一张宜事签，正面是竖排的一句话——40 条用法签 + 20 条今日宜祝福签。
// 每条控制在 16 字以内：竖排要排得下、楷体要看得清。
// 用「今日宜」开头来区分祝福签：票面因此露「宜」字，签上题「今日宜」、盖朱印。
//
// 抽签规则：
// - 每次打开客户端（模块重新求值）换一把种子，所以重开就换一批日期与句子；
// - 种子进哈希的是「种子 + 月份」，因此同一次会话里翻月份、翻回来，那几张纸条不会乱跳；
// - 当月抽 6-10 张，只贴在没有排期条目的日子上——有排期的格子留给内容，纸条不跟它抢地方。
// 用法签 40 条：把工作台真正能做的事，一条一句说清楚。
const TIPS = [
  '卡拖到对话上方就行。',
  '两张卡叠起来就是一张胶囊。',
  '胶囊拖到日历，整张一起排。',
  '排期卡拖回托盘就是撤排期。',
  '托盘右边的小 + 比拖快。',
  '文件拖进任一页就先成灵感。',
  '多选几张，再点成稿。',
  '菜单里能「复制给 AI」。',
  '成稿后素材就不再占托盘。',
  '想再来一版，回墙上再点成稿。',
  '标题封面配图都能一键生成。',
  '风格卡装着你的腔调。',
  '即写即渲染，看得见才敢写。',
  '标签是回到灵感最近的路。',
  '语言可在设置里固定。',
  '数据都在本地，断网也写。',
  '日历能往前翻，翻你的旧日子。',
  '每条灵感都自带缩略图。',
  '成稿后去「内容」页看板。',
  '拖起素材，虚线才亮。',
  '日历只收文件、条目、胶囊。',
  '拖到托盘空白处就是撤回排期。',
  '连续记录在日历左上角。',
  '本月灵感和本月排期各数各的。',
  '胶囊至少两张卡才算一叠。',
  '灵感拖不进日历，别纠结。',
  '换个月份，纸条换一批。',
  '纸条是随机贴的，刷新就变。',
  '排期时间按统一节奏落。',
  '重开客户端，纸条会挪窝。',
  '点日历上的日期，看那天排了什么。',
  '灵感卡整张可点，点开就能改。',
  '风格写在文件里，改文件即改风格。',
  '点胶囊，能看里面每一张。',
  '点标签，就筛出那一类灵感。',
  '成稿卡片点开，还能继续改。',
  '点排期条目，直接打开那篇稿。',
  '卡片角上的数字，是叠着的张数。',
  '按住卡拖动，也能拖到托盘上。',
  '写完的稿子，去内容页找它。',

  // 今日宜 20 条：给日常动作一个落款，像翻到一页黄历。
  '今日宜创作一篇，不必等状态。',
  '今日宜把废句写成开头。',
  '今日宜早一点落笔，晚一点删。',
  '今日宜给灵感一个落款。',
  '今日宜写一封给自己的信。',
  '今日宜存一稿，留给明天的你。',
  '今日宜把日子写成素材。',
  '今日宜慢，慢句子也算数。',
  '今日宜标题一次过。',
  '今日宜写完，哪怕只写一段。',
  '今日宜把「以后」改成「今天」。',
  '今日宜让灵感先跑一会儿。',
  '今日宜留白，也宜填满。',
  '今日宜遇见值得写三遍的句子。',
  '今日宜发出去，不必完美。',
  '今日宜给未来的自己埋个钩子。',
  '今日宜写得不像任何人。',
  '今日宜从第 101 条开始。',
  '今日宜把「写不出来」划掉。',
  '今日宜合上电脑，也算写了。',
]

/** 祝福签统一以「今日宜」起头；票面和签面据此区分印文。 */
export function isBlessing(text) {
  return text.startsWith('今日宜')
}

// 一把会话种子：重开客户端就是另一批纸条。
const SESSION_SEED = Math.random()

function hash(text) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

function mulberry32(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 洗牌取前 n 个：原地换位，只取需要的那么多。 */
function draw(list, count, rand) {
  const copy = list.slice()
  for (let index = 0; index < count; index += 1) {
    const pick = index + Math.floor(rand() * (copy.length - index))
    const held = copy[index]
    copy[index] = copy[pick]
    copy[pick] = held
  }
  return copy.slice(0, count)
}

/**
 * 当月要贴的纸条。
 * @param {string} monthKey - 'YYYY-MM'。
 * @param {number} daysInMonth - 当月天数。
 * @param {Set<number>} busyDays - 已经有排期条目的日子（这些格子不贴）。
 * @returns {Map<number, { text: string, tone: number, tilt: number }>} 日 → 纸条。
 */
export function monthNotes(monthKey, daysInMonth, busyDays) {
  const rand = mulberry32(hash(`${SESSION_SEED}:${monthKey}`))
  const free = []
  for (let day = 1; day <= daysInMonth; day += 1) if (!busyDays.has(day)) free.push(day)
  const count = Math.min(free.length, 6 + Math.floor(rand() * 5))
  const days = draw(free, count, rand).sort((a, b) => a - b)
  const notes = new Map()
  for (const [index, text] of draw(TIPS, days.length, rand).entries()) {
    const seed = hash(text)
    notes.set(days[index], { text, tone: seed % 6, tilt: (seed % 3) - 1 })
  }
  return notes
}
