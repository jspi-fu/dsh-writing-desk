import { resolveProduceInput } from '../src/produce-input.js'
import { allSessionIds, draftLabel, draftOf, GENERAL_DRAFT, workTitle } from '../src/work.js'
import { getDesk, linkWorkSession, toast } from './desk.js'
import { t } from './i18n.js'

const PRESET_WRITING = 'writing'
const GESTURE_CRAFT = '/writing-desk-craft'
const GESTURE_DISTILL = '/writing-desk-distill'
const GESTURE_POLISH = '/writing-desk-polish'

let composer = null
let dockRect = null
let workspace = null
let navigation = 0
let pending = null
let lastSessionId = null

export function setComposer(handle) {
  composer = handle
  if (handle?.sessionId) lastSessionId = handle.sessionId
  if (pending && handle?.sessionId === pending.sessionId) retryPending(pending)
  return () => {
    if (composer === handle) composer = null
  }
}

export function registerDockRect(getter) {
  dockRect = getter
  return () => {
    if (dockRect === getter) dockRect = null
  }
}

export function overDock(x, y) {
  const rect = typeof dockRect === 'function' ? dockRect() : null
  return Boolean(rect) && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

export function setSessionWorkspace(service, getWorkspaceId, getActiveWorkspaceId = null) {
  cancelHandoff()
  const registration = service ? { service, getWorkspaceId, getActiveWorkspaceId } : null
  workspace = registration
  if (!registration) {
    lastSessionId = null
  }
  return () => {
    if (workspace !== registration) return
    workspace = null
    cancelHandoff()
  }
}

function dispatchRefEvent(type, ids) {
  try {
    window.dispatchEvent(new CustomEvent(type, { detail: { ids } }))
  } catch {  }
}

export function startRefDrag(ids) {
  dispatchRefEvent('wd-ref-dragstart', ids)
}

export function endRefDrag() {
  dispatchRefEvent('wd-ref-dragend')
}

/**
 * 把 itemIds/capsuleIds 归一成引用条目。
 * resolveProduceInput 负责去重、滤掉已删除;胶囊单独成条,成员数现场数。
 * @returns {{ items: Array<{kind:'item', id, title}>, capsules: Array<{kind:'capsule', id, name, count}>, sourceIds: string[] }}
 */
export function referenceEntries(input) {
  const state = getDesk().state ?? { items: [], capsules: [] }
  const normalized = Array.isArray(input) ? { itemIds: input } : typeof input === 'string' ? { itemIds: [input] } : input ?? {}
  let sourceIds = []
  try {
    sourceIds = resolveProduceInput(state, normalized).sourceIds
  } catch {
    sourceIds = []
  }
  const byId = new Map(state.items.map(row => [row.id, row]))
  const capsuleIds = Array.isArray(normalized.capsuleIds) ? normalized.capsuleIds : []
  const capsules = capsuleIds
    .map(id => state.capsules?.find(row => row.id === id))
    .filter(Boolean)
  const covered = new Set(capsules.flatMap(capsule => capsule.itemIds))
  const items = sourceIds
    .filter(id => !covered.has(id))
    .map(id => byId.get(id))
    .filter(Boolean)
    .map(item => ({ kind: 'item', id: item.id, title: item.title || t('无标题') }))
  return { items, capsules: capsules.map(c => ({ kind: 'capsule', id: c.id, name: c.name, count: c.itemIds.length })), sourceIds }
}

function normalizeDraftIds(value) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  return [...new Set(list.filter(id => typeof id === 'string' && id && id !== '__proto__'))]
}

export function targetStyleName(draftId) {
  const state = getDesk().state ?? {}
  const styles = Array.isArray(state.styles) ? state.styles : []
  const bound = draftId && draftId !== GENERAL_DRAFT ? styles.find(row => (row.platforms ?? []).includes(draftId)) : null
  return (bound ?? styles.find(row => row.id === state.activeStyleId) ?? styles[0])?.name ?? ''
}

function draftLabelText(draftId) {
  return t(draftLabel(draftId, labelTargets()))
}

function styleNameOf(draftId) {
  return targetStyleName(draftId) || t('默认文风')
}

function produceLine(draftId, sourceRev) {
  const label = draftLabelText(draftId)
  const style = styleNameOf(draftId)
  return draftId === GENERAL_DRAFT
    ? t('用《{style}》文风写一篇通用稿，写回「通用稿」（draftId=general，来源版本 contentRev={rev}）。', { style, rev: sourceRev })
    : t('用《{style}》文风写一篇{label}，写回「{label}」（draftId={id}，来源版本 contentRev={rev}），不要覆盖通用稿。', { style, label, id: draftId, rev: sourceRev })
}

export function produceRequestText(draftIds, sourceDraftId = GENERAL_DRAFT, intent = '', sourceRev = 0) {
  const ids = normalizeDraftIds(draftIds)
  if (!ids.length) return ''
  if (intent) return rewriteRequestText(ids, sourceDraftId, intent, sourceRev)
  const lines = ids.map(draftId => produceLine(draftId, sourceRev))
  return ids.length > 1
    ? t('请按以下目标成稿，每个目标各写一份，不要互相覆盖：\n{lines}', { lines: lines.join('\n') })
    : lines[0]
}

function rewriteLine(targetDraftId, sourceDraftId, intent, sourceRev) {
  const label = draftLabelText(targetDraftId)
  const source = draftLabelText(sourceDraftId)
  const style = styleNameOf(targetDraftId)
  const vars = { label, source, style, id: targetDraftId, rev: sourceRev }
  if (intent === 'source') return t('来源「{source}」已更新，请按最新来源重新改写为{label}，写回「{label}」（draftId={id}，来源版本 contentRev={rev}）；不要覆盖通用稿。', vars)
  if (intent === 'voice') return t('平台文风已改为《{style}》，请按新文风把来源改写为{label}，写回「{label}」（draftId={id}，来源版本 contentRev={rev}）；不要覆盖通用稿。', vars)
  return t('请按平台改写：用《{style}》文风把来源「{source}」改写为{label}，写回「{label}」（draftId={id}，来源版本 contentRev={rev}）；不要覆盖通用稿。', vars)
}

function rewriteRequestText(targetDraftIds, sourceDraftId, intent, sourceRev = 0) {
  const lines = targetDraftIds.map(draftId => rewriteLine(draftId, sourceDraftId, intent, sourceRev))
  return targetDraftIds.length > 1
    ? t('请按以下目标改写，每个目标各写一份，不要互相覆盖：\n{lines}', { lines: lines.join('\n') })
    : lines[0]
}

export function workRefLine(workId, draftId = GENERAL_DRAFT) {
  if (!workId) return ''
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  if (!work) return ''
  if (!draftOf(work, draftId)) return ''
  return `[${t('作品')}] 《${labelOf(draftOf(work, draftId).title || workTitle(work))}》(${workId}) · draftId=${draftId} · ${t(draftLabel(draftId, labelTargets()))}`
}

function labelTargets() {
  return { cms: getDesk().state?.knownSites ?? [] }
}

function labelOf(title) {
  return title || t('未命名作品')
}

export function referenceText(ids) {
  const { items, capsules } = referenceEntries(ids)
  const workId = Array.isArray(ids) || typeof ids === 'string' ? null : ids?.workId ?? null
  const draftId = ids?.draftId ?? GENERAL_DRAFT
  const lines = [
    ...(workRefLine(workId, draftId) ? [workRefLine(workId, draftId)] : []),
    ...items.map(item => `[${t('灵感')}] 《${item.title}》(${item.id})`),
    ...capsules.map(capsule => `[${t('胶囊')}] 《${capsule.name}》(${capsule.id}) · ${capsule.count} ${t('条')}`),
  ]
  return lines.length ? `${t('引用素材')}:\n${lines.join('\n')}` : ''
}

export function referenceIntoDraft(ids) {
  const block = referenceText(ids)
  if (!block) return failure(t('没有可引用的灵感'))
  try {
    const existing = composer?.getDraft?.()
    if (typeof existing !== 'string' || typeof composer.setDraft !== 'function') {
      return failure(t('无法安全追加引用，原草稿未改动'))
    }
    composer.setDraft(existing === '' ? block : `${existing}\n\n${block}`)
  } catch {
    return failure(t('无法安全追加引用，请检查草稿'))
  }
  toast(t('已插入引用,补一句意图再回车'))
  return true
}

export function referenceContext(ids) {
  const state = getDesk().state ?? { items: [], capsules: [] }
  const { items, capsules } = referenceEntries(ids)
  const byId = new Map(state.items.map(row => [row.id, row]))
  const blocks = []
  for (const entry of items) {
    const item = byId.get(entry.id)
    if (!item) continue
    const head = [`## ${item.title || t('无标题')}`]
    if (item.source) head.push(`${t('来源')}: ${item.source}`)
    if (item.url) head.push(`URL: ${item.url}`)
    if (item.media?.src && item.kind !== 'web') head.push(`${t('文件')}: ${item.media.name || item.media.src}`)
    if (item.tags?.length) head.push(`${t('标签')}: ${item.tags.join(', ')}`)
    const body = String(item.body || '').trim()
    blocks.push(`${head.join('\n')}${body ? `\n\n${body.slice(0, 20000)}` : ''}`)
  }
  for (const capsule of capsules) {
    const source = (state.capsules ?? []).find(row => row.id === capsule.id)
    const memberIds = new Set(source?.itemIds ?? [])
    const members = (state.items ?? []).filter(row => memberIds.has(row.id))
    blocks.push(`## ${capsule.name}\n${t('胶囊')} · ${t('{n} 条灵感', { n: members.length })}\n\n${members.map(item => `- ${item.title || t('无标题')}`).join('\n')}`)
  }
  return blocks.length ? `# ${t('图文创作台上下文')}\n\n${blocks.join('\n\n---\n\n')}` : ''
}

export async function copyReferenceForAI(ids) {
  const text = referenceContext(ids)
  if (!text) return toast(t('没有可复制的灵感'), { error: true })
  try {
    await navigator.clipboard.writeText(text)
    toast(t('已复制给 AI'))
    return text
  } catch (err) {
    toast(t('复制失败：{reason}', { reason: err?.message || String(err) }), { error: true })
    return null
  }
}

function quotePayload(ids) {
  const { items, capsules } = referenceEntries(ids)
  const state = getDesk().state ?? { items: [], capsules: [] }
  const byId = new Map(state.items.map(row => [row.id, row]))
  const payload = []
  const workId = Array.isArray(ids) || typeof ids === 'string' ? null : ids?.workId ?? null
  const draftId = ids?.draftId ?? GENERAL_DRAFT
  if (workId) {
    const work = (state.works ?? []).find(row => row.id === workId)
    const current = draftOf(work, draftId)
    if (current) {
      payload.push({
        text: workRefLine(workId, draftId),
        summary: { label: t('作品'), title: current.title || workTitle(work), detail: t('正文写回「{draft}」', { draft: t(draftLabel(draftId, labelTargets())) }) },
      })
    }
  }
  for (const entry of items) {
    const item = byId.get(entry.id)
    if (!item) continue
    payload.push({
      text: `${t('素材')}:《${item.title || t('无标题')}》(${item.id})`,
      summary: {
        label: t('灵感'),
        title: item.title || t('无标题'),
        detail: item.source || (item.kind === 'web' ? '链接' : undefined),
        body: String(item.body || '').slice(0, 160),
      },
    })
  }
  for (const capsule of capsules) {
    payload.push({
      text: `${t('素材')}:《${capsule.name}》(${capsule.id}) · ${capsule.count} ${t('条')}`,
      summary: {
        label: t('胶囊'),
        title: capsule.name,
        detail: t('{n} 条灵感', { n: capsule.count }),
      },
    })
  }
  return payload
}

function failure(text, retry = null) {
  toast(text, { error: true, retry })
  return false
}
function remainingQuotes(handle, payload) {
  return payload.filter(({ text, summary }) => {
    try { return handle.insertQuote(text, summary) !== true } catch { return true }
  })
}
function quoteProgress(total, remaining, retry) {
  const inserted = total - remaining
  return failure(inserted
    ? t('已插入 {inserted}/{total} 条引用，可重试其余引用', { inserted, total })
    : t('引用未插入，可重试'), retry)
}
export function addReferenceToCurrentSession(ids) {
  if (!referenceEntries(ids).sourceIds.length) return failure(t('没有可引用的灵感'))
  const origin = composer
  if (!origin) return failure(t('请先在 DSH 里打开创作模式'))
  if (typeof origin.insertQuote !== 'function') return referenceIntoDraft(ids)
  const version = workspace
  let remaining = quotePayload(ids)
  const total = remaining.length
  const insert = () => {
    if (!remaining.length) return true
    if (workspace !== version) return false
    if (composer !== origin && (!origin.sessionId || composer?.sessionId !== origin.sessionId)) {
      return failure(t('请回到目标会话再重试'), insert)
    }
    remaining = remainingQuotes(composer, remaining)
    if (remaining.length) return quoteProgress(total, remaining.length, insert)
    toast(t('已添加到当前会话'))
    return true
  }
  return insert()
}
function finishPending(result) {
  if (!pending) return
  clearTimeout(pending.timer)
  const { resolve } = pending
  pending = null
  resolve(result)
}
function cancelHandoff() {
  navigation++
  finishPending(false)
}
function insertTextAtCursor(handle, text) {
  const span = handle.captureInsertion?.()
  if (!span || typeof handle.insertText !== 'function') return false
  return handle.insertText((span.end ? '\n\n' : '') + text, { ...span, start: span.end }) === true
}
function insertGesture(handle, gesture) {
  return insertTextAtCursor(handle, gesture + ' ')
}
function insertRequest(handle, request) {
  return insertTextAtCursor(handle, request)
}
function retryPending(batch) {
  if (pending !== batch) return false
  clearTimeout(batch.timer)
  const retry = () => retryPending(batch)
  if (composer?.sessionId !== batch.sessionId) return failure(t('等待目标会话输入框，可回到该会话重试'), retry)
  let gestureReady = !batch.gesture
  if (!gestureReady) {
    try { gestureReady = insertGesture(composer, batch.gesture) } catch {}
    if (gestureReady) batch.gesture = null
  }
  if (gestureReady) batch.remaining = remainingQuotes(composer, batch.remaining)
  let requestReady = !batch.request
  if (gestureReady && !batch.remaining.length && !requestReady) {
    try { requestReady = insertRequest(composer, batch.request) } catch {}
    if (requestReady) batch.request = null
  }
  if (gestureReady && !batch.remaining.length && requestReady) {
    const linkedDrafts = Array.isArray(batch.draftIds) && batch.draftIds.length ? batch.draftIds : [batch.draftId]
    linkedDrafts.filter(Boolean).forEach(draftId => { void linkWorkSession(batch.workId, batch.sessionId, draftId) })
    finishPending(true)
    toast(batch.success)
    return true
  }
  if (batch.attempts < 40) batch.timer = setTimeout(retry, Math.min(500, ++batch.attempts * 120))
  if (!gestureReady) return failure(t('未能安全追加创作手势，可在目标会话重试'), retry)
  if (batch.remaining.length) return quoteProgress(batch.total, batch.remaining.length, retry)
  return failure(t('未能把请求写进目标会话，可在该会话重试'), retry)
}
async function startHandoff(request) {
  cancelHandoff()
  const token = navigation
  const retry = () => token === navigation && startHandoff(request)
  const registration = workspace
  if (!registration) return failure(t('请先在 DSH 里打开创作模式'))
  const { service, getWorkspaceId, getActiveWorkspaceId } = registration
  const { gesture, payload, plain, success, workId, draftId, draftIds, trail } = request
  const linkedDrafts = Array.isArray(draftIds) && draftIds.length ? draftIds : [draftId]
  let retrySafe = true
  try {
    const activeSessionId = composer?.sessionId ?? lastSessionId
    const workspaceId = (activeSessionId && getWorkspaceId?.(activeSessionId)) || getActiveWorkspaceId?.() || null
    let id = null, pendingGesture = null
    if (workspaceId && typeof service.openWorkspace === 'function') {
      await service.openWorkspace(workspaceId, confirmed => {
        if (token !== navigation) return
        id = typeof confirmed === 'string' && confirmed ? confirmed : null
      }, { agentPreset: PRESET_WRITING })
      pendingGesture = gesture
    } else {
      if (typeof service.startSession !== 'function') return failure(t('请先在 DSH 里打开创作模式'))
      const prompt = gesture ? `${gesture}\n\n${plain}` : plain
      retrySafe = false
      if (workspaceId && typeof service.connectWorkspace === 'function') {
        const connected = await service.connectWorkspace(workspaceId, { agentPreset: PRESET_WRITING })
        if (token !== navigation) return false
      }
      await service.startSession(workspaceId ?? undefined, {
        agentPreset: PRESET_WRITING, prompt, whenDraftExists: 'append',
      })
      if (token !== navigation) return false
      toast(t('已请求打开会话并追加材料，请确认输入框后再发送'))
      return true
    }
    if (token !== navigation) return false
    if (!id) return failure(t('未能确认目标会话，请检查输入框后再重试'), retry)
    return new Promise(resolve => {
      pending = { sessionId: id, gesture: pendingGesture, workId, draftId, draftIds: linkedDrafts, remaining: payload, total: payload.length, request: trail || null, success, resolve, attempts: 0 }
      retryPending(pending)
    })
  } catch (err) {
    if (token !== navigation) return false
    if (!retrySafe) return failure(t('会话请求未能确认：{reason}。请先检查输入框。', { reason: err?.message || String(err) }))
    return failure(err?.message || String(err), retry)
  }
}
function clipped(text, limit) {
  const raw = String(text ?? '').trim()
  return raw.length > limit ? `${raw.slice(0, limit)}…` : raw
}

function reviewPayload(workId, picks, draftId) {
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  const current = draftOf(work, draftId)
  if (!current || !Array.isArray(picks) || !picks.length) return []
  const title = clipped(current.title || workTitle(work) || t('未命名作品'), 40)
  const list = picks
    .filter(({ row, i }) => row && Number.isSafeInteger(i))
    .map(({ row, i }) => {
      const meta = [clipped(row.severity, 4) || 'P?', row.axis === 'intent' ? 'Intent' : 'Standards', clipped(row.location, 24)].filter(Boolean).join('·')
      const suggestion = clipped(row.suggestion, 60)
      return `第${i + 1}条(${meta})${suggestion ? `建议：${suggestion}` : ''}`
    })
    .join('、')
  if (!list) return []
  return [{
    text: `[${t('审读发现')}] 《${title}》(${workId}) · draftId=${draftId} · ${list}`,
    summary: { label: t('审读发现'), title: t('{n} 条发现', { n: picks.length }), detail: `${t(draftLabel(draftId, labelTargets()))} · ${t('只处理勾选的发现')}` },
  }]
}

export function openReviewSession(workId, picks, sessionId = null, draftId = GENERAL_DRAFT) {
  const payload = reviewPayload(workId, picks, draftId)
  if (!payload.length) return failure(t('先勾选要处理的发现'))
  const request = {
    gesture: GESTURE_POLISH,
    payload,
    plain: payload.map(row => row.text).join('\n\n'),
    workId, draftId,
    success: t('发现已放进会话输入框,补一句怎么改再发送'),
  }
  if (sessionId) return openExistingSession(sessionId, { workId, draftId }, request)
  return startHandoff(request)
}

export function openSelectionSession(workId, text, draftId = GENERAL_DRAFT) {
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  const excerpt = clipped(text, 600)
  const current = draftOf(work, draftId)
  if (!current || !excerpt) return failure(t('没有选中的正文'))
  const title = clipped(current.title || workTitle(work) || t('未命名作品'), 40)
  const quote = {
    text: `[${t('选段')}] 《${title}》(${workId}) · draftId=${draftId}:「${excerpt}」`,
    summary: { label: t('选段'), title: t('{n} 字', { n: excerpt.length }), detail: t(draftLabel(draftId, labelTargets())), body: excerpt.slice(0, 160) },
  }
  return startHandoff({ gesture: GESTURE_POLISH, payload: [quote], plain: quote.text, workId, draftId,
    success: t('选段已放进会话输入框,补一句怎么改再发送') })
}

export async function openWritingSession(ids) {
  const payload = quotePayload(ids)
  if (!payload.length) return failure(t('没有可引用的灵感'))
  return startHandoff({ gesture: GESTURE_CRAFT, payload, plain: referenceText(ids), workId: ids?.workId, draftId: ids?.workId ? ids.draftId ?? GENERAL_DRAFT : undefined,
    success: t('已打开创作会话,引用放在了输入框') })
}

function workDraftPayload(workId, draftIds) {
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  if (!work) return null
  const present = draftIds.filter(draftId => draftOf(work, draftId))
  const payload = present.map(draftId => ({
    text: workRefLine(workId, draftId),
    summary: {
      label: t('作品'),
      title: labelOf(draftOf(work, draftId)?.title || workTitle(work)),
      detail: t('正文写回「{draft}」', { draft: draftLabelText(draftId) }),
    },
  }))
  return { work, present, payload }
}

export function openProduceSession(workId, draftIds, { request = '', success, sessionId } = {}) {
  const ids = normalizeDraftIds(draftIds)
  const draft = workDraftPayload(workId, ids.length ? ids : [GENERAL_DRAFT])
  if (!draft || !draft.payload.length) return failure(t('没有可引用的稿件'))
  const sentence = String(request ?? '').trim() || produceRequestText(draft.present)
  const handoff = {
    gesture: GESTURE_CRAFT,
    payload: draft.payload,
    plain: [...draft.payload.map(row => row.text), sentence].filter(Boolean).join('\n\n'),
    trail: sentence,
    workId,
    draftId: draft.present[0],
    draftIds: draft.present,
    success: success || t('成稿请求已放进输入框，确认后再发送'),
  }
  if (sessionId) return openExistingSession(sessionId, {}, handoff)
  return startHandoff(handoff)
}

export function openRewriteSession(workId, targetDraftIds, sourceDraftId = GENERAL_DRAFT, options = {}) {
  const ids = normalizeDraftIds(targetDraftIds)
  const draft = workDraftPayload(workId, ids)
  const source = workRefLine(workId, sourceDraftId)
  if (!draft || !draft.payload.length || !source) return failure(t('没有可引用的稿件'))
  const sourceRev = Number.isInteger(options.sourceRev) ? options.sourceRev : (draftOf(draft.work, sourceDraftId)?.contentRev ?? 0)
  const payload = [...draft.payload, {
    text: `${t('改写来源')}: ${source}`,
    summary: { label: t('改写来源'), title: draftLabelText(sourceDraftId), detail: sourceDraftId },
  }]
  const sentence = String(options.request ?? '').trim()
    || (options.intent ? rewriteRequestText(draft.present, sourceDraftId, options.intent, sourceRev) : '')
  return startHandoff({
    gesture: '/writing-desk-rewrite',
    payload,
    plain: [...payload.map(row => row.text), sentence].filter(Boolean).join('\n\n'),
    trail: sentence || null,
    workId,
    draftId: draft.present[0],
    draftIds: draft.present,
    success: t('改写请求已放进输入框，确认后再发送'),
  })
}
export async function openExistingSession(sessionId, ids, request = null) {
  if (!sessionId || typeof workspace?.service.openSession !== 'function') {
    if (request) return startHandoff(request)
    const opened = await openWritingSession(ids)
    if (opened) toast(t('这个版本还不支持回到旧对话，已请求打开创作会话，请确认输入框'))
    return opened
  }
  cancelHandoff()
  const token = navigation
  try {
    await workspace.service.openSession(sessionId)
    if (token !== navigation) return false
    if (request) {
      const linkedDrafts = Array.isArray(request.draftIds) && request.draftIds.length ? request.draftIds : [request.draftId]
      return new Promise(resolve => {
        pending = { sessionId, gesture: request.gesture, workId: request.workId, draftId: request.draftId, draftIds: linkedDrafts, remaining: request.payload, total: request.payload.length, request: request.trail || null, success: request.success, resolve, attempts: 0 }
        retryPending(pending)
      })
    }
    return token === navigation
  } catch (err) {
    return token === navigation && failure(err?.message || String(err), () => token === navigation && openExistingSession(sessionId, ids, request))
  }
}
function styleWorkPayload(workIds) {
  const state = getDesk().state ?? {}
  return (state.works ?? [])
    .filter(work => workIds.includes(work.id))
    .slice(0, 6)
    .map(work => {
      const sessions = allSessionIds(work)
      return {
        text: `[${t('作品')}] 《${workTitle(work)}》(${work.id})${sessions.length ? ` · ${t('创作会话')}: ${sessions.join(', ')}` : ''}`,
        summary: {
          label: t('作品'),
          title: workTitle(work),
          detail: sessions.length ? t('{n} 段创作会话', { n: sessions.length }) : t('没有登记创作会话'),
        },
      }
    })
}

function styleCardPayload(style) {
  const id = typeof style?.id === 'string' ? style.id.trim() : ''
  const name = String(style?.name ?? '').trim().slice(0, 40)
  if (!id) return name ? [{ text: `[${t('风格卡名字')}] ${name}`, summary: { label: t('风格卡名字'), title: name } }] : []
  return [{
    text: `[${t('风格卡')}] 「${name || t('未命名')}」(${id})`,
    summary: { label: t('风格卡'), title: name || t('未命名'), detail: t('在这张卡上迭代') },
  }]
}

function styleMaterialPayload(material, files = []) {
  const text = String(material ?? '').trim()
  const payload = text
    ? [{ text, summary: { label: t('贴的内容'), title: t('{n} 字', { n: text.length }), body: text.slice(0, 160) } }]
    : []
  for (const row of files ?? []) {
    if (!row?.src) continue
    payload.push({ text: `[${t('文件')}] ${row.name} → ${row.src}`, summary: { label: t('文件'), title: row.name, detail: row.src } })
  }
  return payload
}

function startStyleSession(payload, success) {
  if (!payload.length) return failure(t('没有可提炼的内容'))
  return startHandoff({ gesture: GESTURE_DISTILL, payload, plain: payload.map(row => row.text).join('\n\n'), success })
}

export function openStyleSessionFromWorks(workIds, style = null) {
  const ids = (Array.isArray(workIds) ? workIds : []).filter(id => typeof id === 'string' && id)
  if (!ids.length) { toast(t('先勾一篇作品')); return false }
  return startStyleSession([...styleWorkPayload(ids), ...styleCardPayload(style)], t('已打开风格会话,作品放在了输入框'))
}

export function openStyleSession(text, style = null, files = []) {
  return startStyleSession([...styleMaterialPayload(text, files), ...styleCardPayload(style)], t('已打开风格会话,材料放在了输入框'))
}
