// 作品(Work)的领域函数:ADR 0013/0014 定案的第一个实体。素材只存原始输入,
// 正文、封面、配图、意图、审读都活在 Work.current 上;发布时把 current 冻结成 published。
// 纯函数、零依赖(与 state.js 一样被 Host 与 Client 共用),不碰 Store、不做 IO。

const hasText = value => typeof value === 'string' && value.trim().length > 0

/** 发布记录只有两态(ADR 0023):投递即发布,逐平台结果留在 publication.dispatches 里。 */
const PUBLICATION_STATES = ['draft', 'published']
export const PUBLICATION_LABEL = { draft: '草稿', published: '已发布' }

/** current 里允许写、允许冻结的字段;rev 与时间戳由写入口维护。themeId 是这套模板(ADR 0024)。 */
export const CURRENT_FIELDS = ['title', 'coverText', 'article', 'cover', 'images', 'intent', 'review', 'themeId', 'accountName']

/** 从请求/回执里取当前稿快照,只保留可冻结字段;rev 单独随快照传递。 */
export function currentSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const snapshot = { rev: value.rev }
  for (const field of CURRENT_FIELDS) if (value[field] !== undefined) snapshot[field] = value[field]
  return snapshot
}

/** 一篇作品是否已有正文(空草稿可以在作品页直接删,不算写过)。 */
export function workHasText(work) {
  return hasText(work?.current?.article)
}

/**
 * 这篇作品是否已经当过提炼样本(ADR 0029):标记写在根上,由材料被读进会话那一刻落下。
 * 勾选列表据此把它移出「新样本」——同一份写法第二次读,读的是迭代,不是又一次从零开始。
 */
export function workDistilled(work) {
  return typeof work?.distilledAt === 'string' && work.distilledAt.length > 0
}

/** 同源空作品是否完全没开始:可安全复用,不覆盖用户已经写下的任何内容。 */
export function isUntouchedEmptyWork(work, sourceItemIds, sourceCapsuleIds) {
  if (!work || work.archivedAt || work.published || workState(work) !== 'draft') return false
  if ((work.publication?.dispatches ?? []).length || (work.sessionIds ?? []).length) return false
  if (workHasText(work)) return false
  const current = work.current ?? {}
  if (current.cover || (current.images ?? []).length || current.intent || current.review || hasText(current.coverText)) return false
  const same = (a, b) => [...a].sort().join('\u0000') === [...b].sort().join('\u0000')
  if (!same(work.sourceItemIds ?? [], sourceItemIds) || !same(work.sourceCapsuleIds ?? [], sourceCapsuleIds)) return false
  const expectedTitle = (work.sourceSnapshot ?? [])[0]?.title ?? ''
  return !hasText(current.title) || current.title === expectedTitle
}

/**
 * 作品状态:发布记录说了算,缺省是草稿。
 * 认不出的历史值(submitted 等)当成已发布:那个值只可能由成功回执写过(ADR 0023)。
 */
export function workState(work) {
  const status = work?.publication?.status
  if (status === undefined || status === null) return 'draft'
  return PUBLICATION_STATES.includes(status) ? status : 'published'
}

/** 作品标题:当前稿标题;新作品还没写标题时退回来源标题。 */
export function workTitle(work) {
  const own = work?.current?.title
  return hasText(own) ? own : sourceTitle(work)
}

/** 来源标题:第一条来源素材的标题;素材删了也还在(sourceSnapshot 留了快照)。 */
function sourceTitle(work) {
  const first = (work?.sourceSnapshot ?? [])[0]
  return hasText(first?.title) ? first.title : ''
}

/**
 * 一个素材被哪些作品引用。归档不解绑素材(ADR 0023):归档一篇不能让它掉回「未用」,
 * 所以这里只看引用,不看 archivedAt。
 */
export function worksOfItem(state, itemId) {
  return (state?.works ?? []).filter(work => (work.sourceItemIds ?? []).includes(itemId))
}

/** 素材是否已用:只要任一作品引用它,就派生为已用(ADR 0013,不存布尔值)。 */
export function isUsed(state, itemId) {
  return worksOfItem(state, itemId).length > 0
}

/**
 * 作品是否算归档(ADR 0023):手动归档写 archivedAt;自动归档在发布时固化。
 * 旧数据没有发布时快照时才回退到当前开关,避免升级瞬间移动历史作品。
 */
export function isArchived(work, { autoArchive = true } = {}) {
  if (work?.archivedAt) return true
  if (workState(work) !== 'published') return false
  return typeof work?.publication?.autoArchived === 'boolean' ? work.publication.autoArchived : autoArchive
}

/** 当前稿与冻结的发布稿是否已经不一致——作品页据此标「有未发布改动」。 */
export function hasUnpublishedChange(work) {
  const published = work?.published
  if (!published) return false
  const current = work.current ?? {}
  const view = fields => JSON.stringify(CURRENT_FIELDS.map(field => fields[field] ?? null))
  return view(current) !== view(published)
}

/** 按 id 取作品,找不到返回 null(调用方自己决定报什么错)。 */
export function workOfId(state, workId) {
  return (state?.works ?? []).find(work => work.id === workId) ?? null
}

/** Work 的统一构造器:成稿(op)、演示数据、旧数据迁移共用同一份形状,加字段只改这里。 */
export function makeWork({ id, sourceItemIds = [], sourceCapsuleIds = [], sourceSnapshot = [], current = {}, publication = { status: 'draft' }, sessionIds = [], createdAt, updatedAt = createdAt }) {
  return {
    id,
    sourceItemIds: [...sourceItemIds],
    sourceCapsuleIds: [...sourceCapsuleIds],
    sourceSnapshot: sourceSnapshot.map(row => ({ ...row })),
    current: { rev: 0, ...current },
    publication: { ...publication },
    sessionIds: [...sessionIds],
    createdAt,
    updatedAt,
  }
}

/**
 * 交给保存/导出模块的扁平「稿视图」:export.js 与 publish.js 的签名只读这几个字段。
 * 作品的落盘记录(savedPath/savedHashes/savedAt/cliPath)挂在 Work 根上,不污染 current。
 */
export function workDoc(work) {
  return {
    ...(work?.current ?? {}),
    title: workTitle(work),
    savedPath: work?.savedPath,
    savedHashes: work?.savedHashes,
    savedAt: work?.savedAt,
    cliPath: work?.cliPath,
  }
}