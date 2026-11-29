// 发布体检(ADR 0026):发布对话框的前置关卡。输入是一份当前稿快照,
// 输出条目列表;条目分「阻断/提示」两级——阻断项有值就禁用发布按钮,
// 提示项只是提醒,不拦人。纯函数:不碰 DOM、不碰网络,只看字段与集合。
import { t } from './i18n.js'
import { textLength } from './util.js'

// 正文里相对引用的配图:![](images/xxx.png)。发布包按同名文件落 images/。
const IMG_REF_RE = /!\[[^\]]*\]\(\s*(images\/[^)\s]+)\s*\)/g

/** 正文里出现过的 images/… 引用,按出现顺序去重。 */
export function imageRefs(article) {
  const refs = []
  for (const match of String(article ?? '').matchAll(IMG_REF_RE)) refs.push(match[1])
  return [...new Set(refs)]
}

// 粘贴链路保证的引用形态:相对路径 images/<带扩展名的文件名>。形态不合法
// (绝对路径、..、没有扩展名、外链当本地引用)发布时无法解析成宿主文件,算裂图。
const SAFE_REF_RE = /^images\/[\w.-]+\.[a-zA-Z0-9]+$/

/**
 * 发布体检。阻断 = 正文为空、裂图;提示 = 标题、字数、封面、摘要、H1 重复。
 * @param {{title?: string, article?: string, cover?: {src?: string}|null, coverText?: string}} fields - fieldsOf 的形状。
 * @param {{imageNames?: Set<string>}} options - 发布包里实际会有的 images/ 引用清单;不给则只查引用形态。
 * @returns {{level: 'blocker'|'hint', key: string, text: string}[]}
 */
export function inspectPublish(fields, options = {}) {
  const title = String(fields?.title ?? '')
  const article = String(fields?.article ?? '')
  const coverText = String(fields?.coverText ?? '')
  const items = []
  const push = (level, key, text) => items.push({ level, key, text })

  // 阻断:正文为空(顶栏发布钮已有同样判定,这里保证对话框内也拦得住)
  if (!article.trim()) push('blocker', 'article-empty', t('正文还没有内容'))

  // 阻断:裂图。优先用发布包清单做集合差;没有清单就退化为形态检查。
  const refs = imageRefs(article)
  const bad = options.imageNames instanceof Set
    ? refs.filter(ref => !options.imageNames.has(ref))
    : refs.filter(ref => !SAFE_REF_RE.test(ref))
  if (bad.length) push('blocker', 'broken-image',
    t('{n} 张配图发布时会是裂图:{refs}', { n: bad.length, refs: bad.join('、') }))

  // 提示:标题——空标题能发但不体面;超 64 字公众号会截断
  if (!title.trim()) push('hint', 'title-empty', t('还没有标题'))
  else if (title.length > 64) push('hint', 'title-length',
    t('标题 {n} 字,公众号上限 64 字,超出会被截断', { n: title.length }))

  // 提示:字数——公众号单篇正文上限 3 万字
  const words = textLength(article)
  if (words > 30000) push('hint', 'word-count',
    t('正文约 {n} 字,超过公众号 3 万字上限,发布会被拒绝', { n: words }))

  // 提示:封面未设——公众号会用正文首图兜底,但三比例裁剪没有着落
  if (!fields?.cover?.src) push('hint', 'cover-missing', t('还没有封面,公众号会拿正文首图兜底'))

  // 提示:摘要过长——digest0 上限 120 字,发布时超出部分静默截断
  const digest = coverText.trim()
  if (digest.length > 120) push('hint', 'digest-length',
    t('摘要 {n} 字,公众号上限 120 字,超出部分会被截断', { n: digest.length }))

  // 提示:正文 H1 与标题重复——公众号会渲染出两份标题
  const h1 = /^\s*#\s+(.+?)\s*$/m.exec(article)?.[1]?.trim() ?? ''
  if (title.trim() && h1 && h1 === title.trim()) push('hint', 'h1-duplicate',
    t('正文开头的一级标题和文章标题重复,发布后会看到两份'))

  return items
}

/**
 * 发布包里实际会有的 images/ 引用清单:封面落 images/cover.<ext>,
 * 正文里的 images/… 引用发布导出时按同名复制(src/publish.js)。
 * work-editor 在打开发布对话框时算一次,喂给 inspectPublish。
 */
export function publishImageNames(fields) {
  const names = new Set(imageRefs(fields?.article))
  const src = String(fields?.cover?.src ?? '')
  const file = /^writing-desk\/files\/([\w.-]+)$/.exec(src)?.[1]
  if (file) {
    const dot = file.lastIndexOf('.')
    if (dot > 0) names.add(`images/cover${file.slice(dot)}`)
  }
  return names
}
