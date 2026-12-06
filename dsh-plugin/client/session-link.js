import { resolveProduceInput } from '../src/produce-input.js'
import { workTitle } from '../src/work.js'
import { getDesk, linkWorkSession, toast } from './desk.js'
import { t } from './i18n.js'

const PRESET_WRITING = 'writing'
const GESTURE_CRAFT = '/writing-desk-craft'
const GESTURE_DISTILL = '/writing-desk-distill'

let composer = null
let dockRect = null
let workspace = null
let navigation = 0
let pending = null

export function setComposer(handle) {
  composer = handle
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

export function setSessionWorkspace(service, getWorkspaceId) {
  cancelHandoff()
  const registration = service ? { service, getWorkspaceId } : null
  workspace = registration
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

export function workRefLine(workId) {
  if (!workId) return ''
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  if (!work) return ''
  return `[${t('作品')}] 《${workTitle(work)}》(${workId})`
}

export function referenceText(ids) {
  const { items, capsules } = referenceEntries(ids)
  const workId = Array.isArray(ids) || typeof ids === 'string' ? null : ids?.workId ?? null
  const lines = [
    ...(workRefLine(workId) ? [workRefLine(workId)] : []),
    ...items.map(item => `[${t('灵感')}] 《${item.title}》(${item.id})`),
    ...capsules.map(capsule => `[${t('胶囊')}] 《${capsule.name}》(${capsule.count} ${t('条')})`),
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
  if (workId) {
    const work = (state.works ?? []).find(row => row.id === workId)
    if (work) {
      payload.push({
        text: `${t('作品')}:《${workTitle(work)}》(${workId})`,
        summary: { label: t('作品'), title: workTitle(work), detail: t('正文写回这一篇') },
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
      text: `${t('素材')}:《${capsule.name}》(${capsule.count} ${t('条')})`,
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
function insertGesture(handle, gesture) {
  const span = handle.captureInsertion?.()
  if (!span || typeof handle.insertText !== 'function') return false
  return handle.insertText((span.end ? '\n\n' : '') + gesture + ' ', { ...span, start: span.end }) === true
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
  if (gestureReady && !batch.remaining.length) {
    if (batch.workId) void linkWorkSession(batch.workId, batch.sessionId)
    finishPending(true)
    toast(batch.success)
    return true
  }
  if (batch.attempts < 5) batch.timer = setTimeout(retry, ++batch.attempts * 120)
  if (!gestureReady) return failure(t('未能安全追加创作手势，可在目标会话重试'), retry)
  return quoteProgress(batch.total, batch.remaining.length, retry)
}
function targetId(result) {
  const id = typeof result === 'string' ? result : result?.sessionId ?? result?.id ?? result?.session?.id
  return typeof id === 'string' && id.length ? id : null
}
async function startHandoff(request) {
  cancelHandoff()
  const token = navigation
  const retry = () => token === navigation && startHandoff(request)
  const registration = workspace
  if (!registration) return failure(t('请先在 DSH 里打开创作模式'))
  const { service, getWorkspaceId } = registration
  const { gesture, payload, plain, success, workId } = request
  try {
    const rich = typeof composer?.insertQuote === 'function'
    const workspaceId = composer?.sessionId && getWorkspaceId?.(composer.sessionId)
    let id, pendingGesture = null
    if (rich && workspaceId && typeof service.openWorkspace === 'function' && typeof composer.insertText === 'function') {
      await service.openWorkspace(workspaceId, confirmed => { id = targetId(confirmed) }, { agentPreset: PRESET_WRITING })
      pendingGesture = gesture
    } else {
      if (typeof service.startSession !== 'function') return failure(t('请先在 DSH 里打开创作模式'))
      id = targetId(await service.startSession(undefined, {
        agentPreset: PRESET_WRITING, prompt: rich ? gesture : `${gesture}\n\n${plain}`, whenDraftExists: 'append',
      }))
    }
    if (token !== navigation) return false
    if (!id) return failure(t('未能确认目标会话，请检查输入框后再重试'), retry)
    if (!rich) {
      if (workId) void linkWorkSession(workId, id)
      toast(success)
      return true
    }
    return new Promise(resolve => {
      pending = { sessionId: id, gesture: pendingGesture, workId, remaining: payload, total: payload.length, success, resolve, attempts: 0 }
      retryPending(pending)
    })
  } catch (err) {
    if (token !== navigation) return false
    return failure(err?.message || String(err), retry)
  }
}
export async function openWritingSession(ids) {
  const payload = quotePayload(ids)
  if (!payload.length) return failure(t('没有可引用的灵感'))
  return startHandoff({ gesture: GESTURE_CRAFT, payload, plain: referenceText(ids), workId: ids?.workId,
    success: t('已打开创作会话,引用放在了输入框') })
}
export async function openExistingSession(sessionId, ids) {
  if (!sessionId || typeof workspace?.service.openSession !== 'function') {
    const opened = await openWritingSession(ids)
    if (opened) toast(t('这个版本还不支持回到旧对话，已新建一个'))
    return opened
  }
  cancelHandoff()
  const token = navigation
  try {
    await workspace.service.openSession(sessionId)
    return token === navigation
  } catch (err) {
    return token === navigation && failure(err?.message || String(err), () => token === navigation && openExistingSession(sessionId, ids))
  }
}
function styleWorkPayload(workIds) {
  const state = getDesk().state ?? {}
  return (state.works ?? [])
    .filter(work => workIds.includes(work.id))
    .slice(0, 6)
    .map(work => {
      const sessions = (work.sessionIds ?? []).filter(id => typeof id === 'string' && id)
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
