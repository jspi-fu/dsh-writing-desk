import { currentSnapshot, draftOf, GENERAL_DRAFT, resolveDraftId } from '../src/work.js'
import { limitsForTarget } from '../src/platforms.js'
import { publishImages } from '../src/image-refs.js'
import { DEFAULT_STYLE_ID } from '../src/style-presets.js'
import { platformCatalog } from '../src/platform-catalog.js'
import { inspectDraftLimits, inspectPublish } from './publish-check.js'

const IMAGE_KEYS = new Set(['broken-image', 'images-unverified', 'images-pending'])
const LIMIT_KEYS = ['titleMax', 'bodyMax', 'tagsMax', 'imagesMin', 'imagesMax', 'digestMax', 'coverTextMax', 'coverRatios']

const looksLikeLimits = value => Boolean(value && typeof value === 'object' && !Array.isArray(value) && LIMIT_KEYS.some(key => Object.hasOwn(value, key)))
const looksLikeTargets = value => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && ('platforms' in value || 'cms' in value || 'hidden' in value))

export function dispatchDraftGroups(work, platforms, overrides = {}, local = null) {
  const groups = new Map()
  for (const targetId of new Set(platforms)) {
    const draftId = overrides[targetId] === GENERAL_DRAFT ? GENERAL_DRAFT : resolveDraftId(work, targetId)
    const format = targetId === 'weixin' ? 'html' : 'markdown'
    const key = `${draftId}:${format}`
    if (!groups.has(key)) {
      const current = draftOf(work, draftId)
      const fields = local?.draftId === draftId ? { ...current, ...local.fields } : current
      groups.set(key, { draftId, format, platforms: [], snapshot: currentSnapshot({ ...fields, draftId }) })
    }
    groups.get(key).platforms.push(targetId)
  }
  return [...groups.values()]
}

export function inspectTargetImages(snapshot, verified) {
  return inspectPublish(snapshot, verified).filter(row => IMAGE_KEYS.has(row.key))
}

export function inspectTargetDraft(snapshot, targetId, verified, targets) {
  if (looksLikeLimits(verified)) { targets = verified; verified = undefined }
  else if (looksLikeTargets(verified)) { targets = verified; verified = undefined }
  const limits = looksLikeLimits(targets) ? targets : limitsForTarget(targetId, targets)
  return [
    ...inspectDraftLimits(snapshot, limits),
    ...inspectTargetImages(snapshot, verified),
  ]
}

export async function switchWorkDraft(session, draftId, select) {
  const result = await session.save()
  if (result.ok) select(draftId)
  return result
}

export function draftStyleName(state, draftId) {
  const styles = Array.isArray(state?.styles) ? state.styles : []
  const bound = draftId && draftId !== GENERAL_DRAFT ? styles.find(row => (row.platforms ?? []).includes(draftId)) : null
  return (bound
    ?? styles.find(row => row.id === state?.activeStyleId)
    ?? styles.find(row => row.id === DEFAULT_STYLE_ID)
    ?? styles[0])?.name ?? ''
}

export function draftStyleChanged(work, draftId, state) {
  if (!draftId || draftId === GENERAL_DRAFT) return false
  const written = work?.variants?.[draftId]?.style
  const styles = Array.isArray(state?.styles) ? state.styles : []
  const current = styles.find(row => (row.platforms ?? []).includes(draftId))
    ?? styles.find(row => row.id === state?.activeStyleId)
    ?? styles.find(row => row.id === DEFAULT_STYLE_ID)
    ?? styles[0]
  return Boolean(written && current && (written.id !== current.id || written.name !== current.name))
}

export function draftImageCount(draft) {
  return publishImages(draft).length
}

export function platformTargetRows(targets, state = {}, knownSites = []) {
  return platformCatalog({ targets, styles: state?.styles, siteIcons: state?.siteIcons, knownSites })
    .map(row => ({ id: row.id, name: row.name, styleName: row.styleName, state: row.state }))
}
