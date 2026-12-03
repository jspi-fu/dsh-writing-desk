import { t } from './i18n.js'
import { textLength } from './util.js'

import { publishImages } from '../src/image-refs.js'

export function publishImageKey(fields) {
  return JSON.stringify(publishImages(fields).map(({ ref, file }) => ({ ref, file })))
}

export async function checkPublishImages(plan, signal, request = fetch) {
  const files = [...new Set(plan.map(row => row.file).filter(Boolean))]
  const status = new Map()
  for (let i = 0; i < files.length && !signal?.aborted; i += 4) {
    await Promise.all(files.slice(i, i + 4).map(async file => {
      try {
        const response = await request(`writing-desk/files/${file}`, { method: 'HEAD', cache: 'no-store', redirect: 'error', signal })
        status.set(file, response.status)
      } catch {}
    }))
  }
  const imageNames = new Set()
  const unverified = new Set()
  for (const { ref, file } of plan) {
    if (status.get(file) === 200) imageNames.add(ref)
    else if (file && status.get(file) !== 404) unverified.add(ref)
  }
  return { imageNames, unverified }
}

export function inspectPublish(fields, options = {}) {
  const title = String(fields?.title ?? '')
  const article = String(fields?.article ?? '')
  const coverText = String(fields?.coverText ?? '')
  const items = []
  const push = (level, key, text) => items.push({ level, key, text })

  // 阻断:正文为空(顶栏发布钮已有同样判定,这里保证对话框内也拦得住)
  if (!article.trim()) push('blocker', 'article-empty', t('正文还没有内容'))

  const images = publishImages(fields)
  const checked = options.imageNames instanceof Set
  const unknown = images.filter(({ ref }) => options.unverified?.has(ref)).map(row => row.ref)
  const bad = images.filter(({ ref, file }) => !file || (checked && !options.imageNames.has(ref) && !options.unverified?.has(ref))).map(row => row.ref)
  if (bad.length) push('blocker', 'broken-image',
    t('{n} 张配图发布时会是裂图:{refs}', { n: bad.length, refs: bad.join('、') }))
  if (unknown.length) push('blocker', 'images-unverified', t('未能核实本地配图：{refs}', { refs: unknown.join('、') }))
  if (!checked && images.some(row => row.file)) push('blocker', 'images-pending', t('正在检查本地配图…'))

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
