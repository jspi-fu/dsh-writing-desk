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
  const rows = [...(targets?.platforms ?? []), ...(targets?.cms ?? []), ...(targets?.connections ?? [])]
  const row = rows.find(entry => entry?.id === id)
  if (row?.limits && typeof row.limits === 'object' && Object.keys(row.limits).length) return row.limits
  return PLATFORM_LIMITS[id] ?? {}
}
