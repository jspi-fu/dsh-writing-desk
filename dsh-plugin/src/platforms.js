export const PLATFORMS = ['公众号', '小红书', '知乎']

export const MAX_DISPATCH_TARGETS = 24
export const BRIDGE_ADAPTERS = {
  weixin: '公众号',
  zhihu: '知乎',
  juejin: '掘金',
  weibo: '微博',
  bilibili: 'B站',
  douban: '豆瓣',
  baijiahao: '百家号',
  sohu: '搜狐号',
  csdn: 'CSDN',
  segmentfault: '思否',
  yuque: '语雀',
  xueqiu: '雪球',
  woshipm: '人人都是产品经理',
  '51cto': '51CTO',
  imooc: '慕课手记',
  oschina: '开源中国',
  cnblogs: '博客园',
  eastmoney: '东方财富',
  aliyun: '阿里云开发者社区',
  sspai: '少数派',
  xiaohongshu: '小红书',
}

export const LIMIT_RANGES = {
  titleMax: [1, 1000],
  bodyMax: [1, 1000000],
  digestMax: [1, 10000],
  tagsMax: [1, 1000],
  imagesMin: [0, 100],
  imagesMax: [1, 1000],
  coverTextMax: [1, 1000],
}
export const RATIO_MIN = 0.05
export const RATIO_MAX = 10
export const MAX_RATIOS = 8

export const WEIXIN_LIMITS = {
  titleMax: 64,
  bodyMax: 30000,
  digestMax: 120,
  coverTextMax: 40,
  coverRatios: [2.35, 1],
}

export const XIAOHONGSHU_LIMITS = {
  titleMax: 20,
  bodyMax: 1000,
  tagsMax: 10,
  imagesMin: 1,
  imagesMax: 18,
  coverRatios: [0.75],
}

export const PLATFORM_LIMITS = {
  weixin: WEIXIN_LIMITS,
  xiaohongshu: XIAOHONGSHU_LIMITS,
}

export function limitsForTarget(id, targets) {
  if (!id || id === 'general') return {}
  const platformRow = (targets?.platforms ?? []).find(entry => entry?.id === id)
  const cmsRow = (targets?.cms ?? []).find(entry => entry?.id === id)
  const row = platformRow ?? cmsRow
  const fallback = cmsRow && !platformRow ? {} : PLATFORM_LIMITS[id] ?? {}
  return row?.limits && typeof row.limits === 'object' ? { ...fallback, ...row.limits } : { ...fallback }
}
