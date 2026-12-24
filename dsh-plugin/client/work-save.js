const unsaved = new Map()
const deleting = new Map()

const draftKey = (id, draftId) => `${id}:${draftId}`

export function deleteWorkDraft(id, remove, draftId) {
  const key = draftId === undefined ? id : draftKey(id, draftId)
  if (deleting.has(key)) return deleting.get(key)
  const sessions = [...unsaved.values()].filter(session => session.workId === id && (draftId === undefined || session.draftId === draftId))
  const deletion = Promise.all(sessions.map(session => session.pending)).then(remove).then(confirmed => {
    if (confirmed) sessions.forEach(session => session.reset())
    return confirmed
  }).finally(() => deleting.delete(key))
  deleting.set(key, deletion)
  return deletion
}

export function openWorkDraft(id, draft, rev, write, identity) {
  const draftId = identity?.draftId ?? 'general'
  const key = draftKey(id, draftId)
  if (unsaved.has(key)) return unsaved.get(key)
  let state = { draft, rev, contentRev: identity?.contentRev ?? 0, dirty: false, saving: false, conflict: null, error: null }
  let pending = null
  const listeners = new Set()

  function change(patch) {
    state = { ...state, ...patch }
    if (state.dirty || state.saving) unsaved.set(key, session)
    else if (unsaved.get(key) === session) unsaved.delete(key)
    listeners.forEach(notify => notify())
  }

  function reset(draft = state.draft, rev = state.rev, contentRev = state.contentRev) {
    change({ draft, rev, contentRev, dirty: false, conflict: null, error: null })
  }

  function save({ overwrite = false } = {}) {
    if (deleting.has(id) || deleting.has(key)) return Promise.resolve({ ok: false })
    if (pending) return pending
    if (state.conflict && !overwrite) return Promise.resolve({ ...state.conflict, ok: false, conflict: true })
    const saved = () => ({ ok: true, fields: { ...state.draft, rev: state.rev, ...(identity ? { draftId, contentRev: state.contentRev } : {}) } })
    if (!state.dirty) return Promise.resolve(saved())
    pending = Promise.resolve().then(async () => {
      while (state.dirty) {
        if (deleting.has(id) || deleting.has(key)) return { ok: false }
        const sent = state.draft
        const fields = { ...sent, rev: state.conflict?.rev ?? state.rev, ...(identity ? { draftId } : {}) }
        if (!fields.cover) delete fields.cover
        const result = await write(id, fields)
        if (!result.ok) {
          change(result.conflict ? { conflict: result } : { error: result.message })
          return result
        }
        change({ rev: result.rev, contentRev: result.contentRev ?? state.contentRev, dirty: state.dirty && state.draft !== sent, conflict: null, error: null })
      }
      return saved()
    }).catch(error => {
      change({ error: error.message })
      return { ok: false, message: error.message }
    }).finally(() => {
      pending = null
      change({ saving: false })
    })
    change({ saving: true })
    return pending
  }

  const session = {
    save, reset, workId: id, draftId,
    get pending() { return pending },
    getSnapshot: () => state,
    subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify) },
    edit(key, value, meta) {
      if (state.draft[key] === value) return
      const patch = { draft: { ...state.draft, [key]: value }, dirty: true, error: null }
      // 输入法组合期间不上报改动；若这期间会话已接受远端正文，不能拿新 rev 静默覆盖它
      if (meta?.compositionBase != null && state.draft[key] !== meta.compositionBase && !state.conflict) {
        patch.conflict = { rev: state.rev }
      }
      change(patch)
    },
    observe(draft, rev, contentRev) {
      if (state.saving || rev <= state.rev || rev <= (state.conflict?.rev ?? -1)) return
      if (state.dirty) change({ conflict: { rev } })
      else reset(draft, rev, contentRev)
    },
  }
  return session
}
