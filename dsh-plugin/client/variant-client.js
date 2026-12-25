import { currentSnapshot, draftOf, GENERAL_DRAFT, resolveDraftId } from '../src/work.js'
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
