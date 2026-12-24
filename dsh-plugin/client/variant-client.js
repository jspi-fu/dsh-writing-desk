import { currentSnapshot, draftOf, GENERAL_DRAFT, resolveDraftId } from '../src/work.js'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'
import { publishImages } from '../src/image-refs.js'
import { DEFAULT_STYLE_ID } from '../src/style-presets.js'
import { inspectPublish } from './publish-check.js'

const WEIXIN_HINTS = new Set(['title-length', 'word-count', 'cover-missing', 'digest-length'])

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

export function inspectTargetDraft(snapshot, targetId, verified) {
  return inspectPublish(snapshot, verified).filter(row => targetId === 'weixin' || !WEIXIN_HINTS.has(row.key))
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
  const hidden = new Set(Array.isArray(targets?.hidden) ? targets.hidden : [])
  const snapshots = new Map((Array.isArray(targets?.platforms) ? targets.platforms : []).map(row => [row.id, row]))
  const sites = new Map()
  for (const site of Array.isArray(targets?.cms) ? targets.cms : []) {
    if (site?.id) sites.set(site.id, { id: site.id, name: site.name || site.url || site.id, state: site.connected ? 'ready' : 'offline' })
  }
  for (const site of Array.isArray(knownSites) ? knownSites : []) {
    if (site?.id && !sites.has(site.id)) sites.set(site.id, { id: site.id, name: site.name || site.id, state: 'stale' })
  }
  const seen = new Set()
  const rows = []
  for (const [id, fallback] of Object.entries(BRIDGE_ADAPTERS)) {
    seen.add(id)
    const snapshot = snapshots.get(id)
    rows.push({
      id,
      name: snapshot?.name || fallback,
      styleName: draftStyleName(state, id),
      state: hidden.has(id) ? 'hidden' : !targets ? 'unknown' : !snapshot ? 'missing' : snapshot.authenticated ? 'ready' : 'login',
    })
  }
  for (const site of sites.values()) {
    if (seen.has(site.id)) continue
    seen.add(site.id)
    rows.push({ ...site, styleName: draftStyleName(state, site.id) })
  }
  return rows
}
