import { t } from './i18n.js'
import { textLength } from './util.js'
import { WEIXIN_LIMITS } from '../src/platforms.js'
import { COVER_RATIOS } from './cover-crop.js'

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
        const response = await request(`/writing-desk/files/${file}`, { method: 'HEAD', cache: 'no-store', redirect: 'error', signal })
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
  const items = []
  const push = (level, key, text) => items.push({ level, key, text })

  if (!article.trim()) push('blocker', 'article-empty', t('正文还没有内容'))

  const images = publishImages(fields)
  const checked = options.imageNames instanceof Set
  const unknown = images.filter(({ ref }) => options.unverified?.has(ref)).map(row => row.ref)
  const bad = images.filter(({ ref, file }) => !file || (checked && !options.imageNames.has(ref) && !options.unverified?.has(ref))).map(row => row.ref)
  if (bad.length) push('blocker', 'broken-image',
    t('{n} 张配图发布时会是裂图:{refs}', { n: bad.length, refs: bad.join('、') }))
  if (unknown.length) push('blocker', 'images-unverified', t('未能核实本地配图：{refs}', { refs: unknown.join('、') }))
  if (!checked && images.some(row => row.file)) push('blocker', 'images-pending', t('正在检查本地配图…'))

  if (!title.trim()) push('hint', 'title-empty', t('还没有标题'))
  else if (title.length > WEIXIN_LIMITS.titleMax) push('hint', 'title-length',
    t('标题 {n} 字,公众号上限 64 字,超出会被截断', { n: title.length }))

  const words = textLength(article)
  if (words > WEIXIN_LIMITS.bodyMax) push('hint', 'word-count',
    t('正文约 {n} 字,超过公众号 3 万字上限,发布会被拒绝', { n: words }))

  if (!fields?.cover?.src) push('hint', 'cover-missing', t('还没有封面,公众号会拿正文首图兜底'))

  const digest = String(fields?.digest ?? '').trim()
  if (digest.length > WEIXIN_LIMITS.digestMax) push('hint', 'digest-length',
    t('摘要 {n} 字,公众号上限 120 字,超出部分会被截断', { n: digest.length }))

  const h1 = /^\s*#\s+(.+?)\s*$/m.exec(article)?.[1]?.trim() ?? ''
  if (title.trim() && h1 && h1 === title.trim()) push('hint', 'h1-duplicate',
    t('正文开头的一级标题和文章标题重复,发布后会看到两份'))

  return items
}

export function inspectDraftLimits(draft, limits = {}) {
  const title = String(draft?.title ?? '')
  const article = String(draft?.article ?? '')
  const tags = Array.isArray(draft?.tags) ? draft.tags.filter(tag => typeof tag === 'string' && tag.trim()) : []
  const images = draftImageCount(draft)
  const strict = Number.isFinite(limits?.imagesMin)
  const maxLevel = strict ? 'blocker' : 'hint'
  const items = []
  const push = (level, key, text) => items.push({ level, key, text })

  if (!article.trim()) push('blocker', 'article-empty', t('正文还没有内容'))
  if (!title.trim()) push('hint', 'title-empty', t('还没有标题'))
  else if (Number.isFinite(limits?.titleMax) && title.length > limits.titleMax) {
    push(maxLevel, 'title-length', t('标题 {n} 字，平台上限 {max} 字，超出部分会被截断', { n: title.length, max: limits.titleMax }))
  }

  const words = textLength(article)
  if (Number.isFinite(limits?.bodyMax) && words > limits.bodyMax) {
    push(maxLevel, 'word-count', t('正文约 {n} 字，平台上限 {max} 字，超出部分会被截断', { n: words, max: limits.bodyMax }))
  }

  if (Number.isFinite(limits?.tagsMax) && tags.length > limits.tagsMax) {
    push(maxLevel, 'tags-max', t('话题 {n} 个，上限 {max} 个，超出部分会被丢弃', { n: tags.length, max: limits.tagsMax }))
  }

  if (Number.isFinite(limits?.imagesMin) && images < limits.imagesMin) {
    push('blocker', 'images-min', t('至少需要 {min} 张图片，当前 {n} 张', { n: images, min: limits.imagesMin }))
  }
  if (Number.isFinite(limits?.imagesMax) && images > limits.imagesMax) {
    push('hint', 'images-max', t('图片 {n} 张，上限 {max} 张，超出部分会被丢弃', { n: images, max: limits.imagesMax }))
  }

  const digest = String(draft?.digest ?? '')
  if (Number.isFinite(limits?.digestMax) && digest.length > limits.digestMax) {
    push('hint', 'digest-length', t('摘要 {n} 字，平台上限 {max} 字，超出部分会被截断', { n: digest.length, max: limits.digestMax }))
  }

  const coverText = String(draft?.coverText ?? '')
  if (Number.isFinite(limits?.coverTextMax) && coverText.length > limits.coverTextMax) {
    push('hint', 'cover-text-length', t('封面文案 {n} 字，上限 {max} 字，超出部分会被截断', { n: coverText.length, max: limits.coverTextMax }))
  }
  if (Number.isFinite(limits?.coverTextMax) && !draft?.cover?.src) {
    push('hint', 'cover-missing', t('还没有封面,公众号会拿正文首图兜底'))
  }

  const h1 = /^\s*#\s+(.+?)\s*$/m.exec(article)?.[1]?.trim() ?? ''
  if (title.trim() && h1 && h1 === title.trim()) push('hint', 'h1-duplicate',
    t('正文开头的一级标题和文章标题重复,发布后会看到两份'))

  const coverRatios = Array.isArray(limits?.coverRatios) ? limits.coverRatios.filter(ratio => Number.isFinite(ratio) && ratio > 0) : []
  if (coverRatios.length && draft?.cover?.src) {
    const missing = coverRatios.filter(ratio => !coverFitsRatio(draft.cover, ratio))
    if (missing.length) push('hint', 'cover-ratio', t('封面比例不是平台要求的 {ratios}，发布前请换一张合适的封面', { ratios: missing.map(ratioText).join('、') }))
  }

  return items
}

function coverFitsRatio(cover, ratio) {
  if (COVER_RATIOS.some(row => row.ratio === ratio && cover?.crops?.[row.key])) return true
  const width = Number(cover?.w)
  const height = Number(cover?.h)
  if (!(width > 0 && height > 0)) return false
  return Math.abs(width / height - ratio) <= ratio * 0.03
}

function ratioText(ratio) {
  return `${ratio}:1`
}

function draftImageCount(draft) {
  const sources = new Set()
  if (typeof draft?.cover?.src === 'string' && draft.cover.src) sources.add(draft.cover.src)
  for (const image of Array.isArray(draft?.images) ? draft.images : []) {
    if (typeof image?.src === 'string' && image.src) sources.add(image.src)
  }
  for (const match of String(draft?.article ?? '').matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)/g)) sources.add(match[1])
  return sources.size
}
