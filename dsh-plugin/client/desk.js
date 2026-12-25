import React from 'react'
import { lang, setLanguagePreference, t } from './i18n.js'
import { deleteWorkDraft } from './work-save.js'
import { subscribeBridgeStream } from './bridge-stream.js'
import { createBridgeRefresh } from './bridge-refresh.js'
import { draftOf, workLatestRev } from '../src/work.js'

const BASE = '/writing-desk/'

let snapshot = {
  state: null, canUndo: false, error: null,
  view: 'home', workId: null, query: '', kindFilter: 'all',
  wallQuery: '', wallSort: 'new', wallTagsOpen: false, capsuleAdd: null,
  capsuleId: null, tagFilter: null, selection: null, menu: null,
  settings: null, settingsOpen: false, toast: null, capture: null, dialog: null,
  distill: null, distillWorkIds: null, produce: null, produceTarget: null, produceTargets: [], lastProduce: null, dispatchTargets: null,
}
export const EMPTY_LIST = []
const listeners = new Set()
let workFlush = null

export function setWorkFlush(fn) {
  workFlush = fn
}

export async function flushWork() {
  return workFlush ? workFlush() : true
}

export function getDesk() {
  return snapshot
}

export function setDesk(patch) {
  snapshot = { ...snapshot, ...(typeof patch === 'function' ? patch(snapshot) : patch) }
  listeners.forEach(fn => fn())
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useDesk(selector) {
  return React.useSyncExternalStore(subscribe, () => selector(snapshot))
}

async function request(path, body, signal) {
  const res = await fetch(BASE + path, body === undefined ? { headers: { 'x-writing-desk-lang': lang() }, signal } : {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-writing-desk-lang': lang() }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.error || t('请求失败（{status}）', { status: res.status }))
    error.status = res.status
    error.data = data
    throw error
  }
  return data
}

let toastTimer = null
export function toast(text, { undo = false, error = false, details = [], retry = null } = {}) {
  clearTimeout(toastTimer)
  setDesk({ toast: { text, undo, error, details, retry, key: Date.now() } })
  if (!error) toastTimer = setTimeout(() => setDesk({ toast: null }), undo || text.length > 24 ? 6000 : 3200)
}

export async function retryToast(original) {
  if (getDesk().toast !== original || !original?.retry) return
  const result = await original.retry()
  if (result !== false && getDesk().toast === original) setDesk({ toast: null })
}

export function report(err, options = {}) {
  toast(err.message || String(err), { error: true, ...options })
}

export async function loadDesk() {
  try {
    const settings = await request('settings')
    setLanguagePreference(settings.language)
    const data = await request('state')
    setDesk({ settings, state: data.state, canUndo: data.canUndo, error: null })
    void fetchDispatchTargets()
  } catch (err) {
    setDesk({ error: err.message })
  }
}

export async function refreshState() {
  try {
    const data = await request('state')
    setDesk({ state: data.state, canUndo: data.canUndo, error: null })
    return data.state
  } catch {
    return null
  }
}

export async function dispatchOps(ops, { label = t('操作'), undoable = true, silent = false, quiet = false, retry = null } = {}) {
  try {
    const data = await request('ops', { ops, label, undoable })
    if (!Array.isArray(data?.receipts) || !Array.isArray(data?.errors)) throw new Error(t('未收到保存回执，请先核对再操作。'))
    if (data.state) setDesk({ state: data.state, canUndo: data.errors.length ? snapshot.canUndo : (undoable || snapshot.canUndo) })
    if (!quiet && data.errors?.length) toast(data.errors[0], { error: true, details: data.errors, retry })
    else if (!silent && data.receipts?.[0]) toast(data.receipts[0].text, { undo: undoable })
    return data
  } catch (err) {
    if (!quiet) report(err, { retry })
    return null
  }
}

export async function addCapsuleMembers(capsule, picked) {
  const data = await dispatchOps([{ op: 'update_capsule', id: capsule.id, itemIds: [...capsule.itemIds, ...picked] }], { label: t('添加灵感') })
  if (data && !data.errors?.length && data.receipts?.some(row => row.kind === 'capsule' && row.target === capsule.id) && snapshot.capsuleAdd === capsule.id) {
    setDesk({ capsuleAdd: null })
  }
}

export async function undo() {
  try {
    const data = await request('undo', {})
    setDesk({ state: data.state, canUndo: data.canUndo, toast: null })
    if (data.label) toast(t('已撤销：{label}', { label: data.label }))
  } catch (err) {
    report(err)
  }
}

export function openItem(id) {
  setDesk({ capture: { mode: 'edit', id } })
}

export function openWork(id) {
  setDesk(s => {
    markSeen(id, readWorkRev(s.state, id))
    return { workId: id }
  })
}

export function closeWork() {
  setDesk({ workId: null })
}

function readWorkRev(state, workId) {
  const work = (state?.works ?? []).find(row => row.id === workId)
  return work ? workLatestRev(work) : 0
}

function readSeen() {
  try {
    const raw = JSON.parse(localStorage.getItem('writing-desk-intake') ?? '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

export function seenRevOf(id) {
  return readSeen()[id] ?? 0
}

function markSeen(id, rev) {
  if (!id || typeof rev !== 'number') return
  const seen = readSeen()
  if ((seen[id] ?? 0) >= rev) return
  seen[id] = rev
  try { localStorage.setItem('writing-desk-intake', JSON.stringify(seen)) } catch {  }
}

export function openCapsule(id) {
  setDesk({ capsuleId: id })
}

export function closeCapsule() {
  setDesk({ capsuleId: null })
}

export function openMenu(at, items) {
  setDesk({ menu: { x: at.x, y: at.y, anchor: at.anchor ?? null, align: at.align ?? 'end', items } })
}

export function closeMenu() {
  setDesk({ menu: null })
}

export function toggleSelect(kind, id) {
  setDesk(s => {
    const key = kind === 'capsule' ? 'capsules' : 'items'
    const current = s.selection ?? { items: [], capsules: [] }
    const list = current[key].includes(id) ? current[key].filter(row => row !== id) : [...current[key], id]
    return { selection: { ...current, [key]: list } }
  })
}

export function clearSelection() {
  setDesk({ selection: null })
}

export async function previewMediaDesk() {
  return request('migrate/preview')
}

export async function migrateMediaDesk(selection, { includeSamples = false, selectionIds } = {}) {
  const body = { includeSamples }
  if (selection) body.selection = selection
  if (selectionIds) body.selectionIds = selectionIds
  const data = await request('migrate', body)
  if (data.state) setDesk({ state: data.state })
  return data
}

export async function importData(data, { includeSamples = false } = {}) {
  const result = await request('data/import', { data, includeSamples })
  if (result.state) setDesk({ state: result.state })
  return result
}

export async function saveSettings(payload) {
  try {
    const settings = await request('settings', payload)
    setLanguagePreference(settings.language)
    setDesk({ settings })
    toast(t('设置已保存'))
    return true
  } catch (err) {
    report(err)
    return false
  }
}

export async function pickFolder(initial = '') {
  try {
    return await request('pick-folder', { initial })
  } catch (err) {
    report(err)
    return { canceled: true }
  }
}


export async function fetchDispatchTargets() {
  try {
    const data = await request('bridge/targets')
    const targets = data?.targets ?? null
    setDesk({ dispatchTargets: targets })
    return targets
  } catch {
    setDesk({ dispatchTargets: null })
    return null
  }
}

export async function dispatchPublish(id, platforms, html, snapshot, extras, draftId = snapshot?.draftId ?? 'general') {
  try {
    const body = { id, draftId, platforms }
    if (typeof html === 'string' && html) body.html = html
    if (snapshot && typeof snapshot === 'object') body.snapshot = snapshot
    if (extras && typeof extras === 'object') Object.assign(body, extras)
    const data = await request('work/dispatch', body)
    const state = data?.state
    if (typeof data?.operationId !== 'string' || !data.operationId.trim() || !Array.isArray(state?.items)
      || !Array.isArray(state.capsules) || !Array.isArray(state.works) || !state.works.some(work => work?.id === id)) {
      throw new Error(t('提交未确认，请先核对'))
    }
    setDesk({ state })
    return data
  } catch (err) {
    report(err)
    return null
  }
}

export async function createWork(input) {
  try {
    const data = await request('ops', { ops: [{ op: 'create_work', ...input }], label: t('成稿') })
    setDesk({ state: data.state, canUndo: true })
    if (data.errors?.length) {
      report(new Error(data.errors[0]))
      return null
    }
    if (data.receipts?.[0]) toast(data.receipts[0].text, { undo: true })
    return data.receipts?.[0]?.target ?? null
  } catch (err) {
    report(err)
    return null
  }
}

function workReceipt(data, id) {
  if (data?.errors?.length) throw new Error(data.errors[0])
  const receipt = data?.receipts?.[0]
  if (!Array.isArray(data?.errors) || (data.conflicts !== undefined && (!Array.isArray(data.conflicts) || data.conflicts.length))
    || !Array.isArray(data.receipts) || data.receipts.length !== 1 || receipt?.kind !== 'work' || receipt.target !== id
    || typeof receipt.text !== 'string' || !receipt.text.trim() || !Array.isArray(data.state?.works)) throw new Error(t('提交未确认，请先核对'))
  return receipt
}
export async function saveWorkFields(workId, fields, { silent = true } = {}) {
  try {
    if (!Number.isSafeInteger(fields.rev) || fields.rev < 0 || !Number.isSafeInteger(fields.rev + 1)) throw new Error(t('提交未确认，请先核对'))
    const data = await request('ops', { ops: [{ op: 'update_work', id: workId, ...fields }], label: t('保存作品'), undoable: false })
    const current = Array.isArray(data?.state?.works) && draftOf(data.state.works.find(row => row?.id === workId), fields.draftId ?? 'general')
    const rev = current?.rev
    const conflict = data?.conflicts?.[0]
    if (Array.isArray(data?.conflicts) && data.conflicts.length === 1 && Array.isArray(data.errors) && data.errors.length
      && Array.isArray(data.receipts) && !data.receipts.length && Number.isSafeInteger(rev) && rev >= 0 && rev !== fields.rev && rev === conflict?.rev) {
      setDesk({ state: data.state })
      return { ok: false, conflict: true, rev, message: conflict.message }
    }
    workReceipt(data, workId)
    if (rev !== fields.rev + 1) throw new Error(t('提交未确认，请先核对'))
    setDesk({ state: data.state })
    return { ok: true, rev, contentRev: current.contentRev ?? 0 }
  } catch (err) {
    if (!silent) report(err)
    return { ok: false, message: err.message }
  }
}

export function deleteWork(workId) {
  return deleteWorkDraft(workId, async () => {
    try {
      const data = await request('ops', { ops: [{ op: 'delete_work', id: workId }], label: t('删除作品') })
      const receipt = workReceipt(data, workId)
      if (data.state.works.some(row => row?.id === workId)) throw new Error(t('提交未确认，请先核对'))
      setDesk({ state: data.state, canUndo: true, workId: snapshot.workId === workId ? null : snapshot.workId })
      toast(receipt.text, { undo: true })
      return true
    } catch (err) {
      report(err)
      return false
    }
  })
}

export async function archiveWork(workId) {
  const data = await dispatchOps([{ op: 'archive_work', id: workId }], { label: t('归档作品') })
  return Boolean(data && !data.errors?.length)
}

export async function createWorkVariant(workId, draftId, sourceDraftId, sourceRev) {
  try {
    const data = await request('ops', { ops: [{ op: 'create_work_variant', id: workId, draftId, sourceDraftId, sourceRev }], label: t('新建平台稿') })
    workReceipt(data, workId)
    if (!draftOf(data.state.works.find(row => row.id === workId), draftId)) throw new Error(t('提交未确认，请先核对'))
    setDesk({ state: data.state, canUndo: true })
    return true
  } catch (err) {
    report(err)
    return false
  }
}

export function deleteWorkVariant(workId, draftId, rev) {
  return deleteWorkDraft(workId, async () => {
    try {
      const data = await request('ops', { ops: [{ op: 'delete_work_variant', id: workId, draftId, rev }], label: t('删除平台稿') })
      const receipt = workReceipt(data, workId)
      if (draftOf(data.state.works.find(row => row.id === workId), draftId)) throw new Error(t('提交未确认，请先核对'))
      setDesk({ state: data.state, canUndo: true })
      toast(receipt.text, { undo: true })
      return true
    } catch (err) {
      report(err)
      return false
    }
  }, draftId)
}

export async function linkWorkSession(workId, sessionId, draftId) {
  if (!workId || !sessionId) return
  try {
    const data = await request('ops', { ops: [{ op: 'link_work_session', id: workId, sessionId, ...(draftId ? { draftId } : {}) }], label: t('记录创作会话'), undoable: false })
    if (data.state) setDesk({ state: data.state })
  } catch {  }
}

export async function fetchBridgeStatus(signal) {
  return request('bridge/status', undefined, signal)
}

export function subscribeBridgeStatus(callbacks) {
  return subscribeBridgeStream({ ...callbacks, url: BASE + 'bridge/events', headers: { 'x-writing-desk-lang': lang() } })
}

export function subscribeBridgeRefresh(refresh = refreshState) {
  return createBridgeRefresh({
    url: BASE + 'bridge/events',
    headers: { 'x-writing-desk-lang': lang() },
    refresh,
  })
}

function captureReceipt(data, op) {
  const { receipts, errors, state } = data ?? {}
  if (Array.isArray(errors) && errors.length && Array.isArray(receipts) && !receipts.length) {
    throw Object.assign(new Error(errors[0]), { retryable: true })
  }
  const row = Array.isArray(receipts) && receipts.length === 1 ? receipts[0] : null
  if (Array.isArray(errors) && !errors.length && row?.text && Array.isArray(state?.items)) {
    const target = op.op === 'add_item' ? row.target : op.id
    const present = typeof target === 'string' && state.items.some(item => item?.id === target)
    if (op.op === 'delete_item') {
      if (op.id && !present && !row.kind && !row.target) return row
    } else if (present && row.kind === 'item' && row.target === target) return row
    else if (present && op.op === 'update_item' && row.kind === 'capsule' && state.capsules?.some(c => c.id === row.target && c.itemIds?.includes(target))) return row
  }
  throw new Error(t('未收到保存回执，请先核对再操作。'))
}

export async function writeCaptureItem(op, label) {
  const data = await request('ops', { ops: [op], label, undoable: true })
  const receipt = captureReceipt(data, op)
  setDesk({ state: data.state, canUndo: true })
  return receipt
}

export async function captureUrl(url, extra = {}) {
  try {
    const data = await request('capture-url', { url, ...extra })
    const receipt = captureReceipt(data, { op: 'add_item' })
    if (data.id !== receipt.target) throw new Error(t('未收到保存回执，请先核对再操作。'))
    setDesk({ state: data.state, canUndo: true })
    toast(t('已收下'), { undo: true })
    return data.id
  } catch (err) {
    report(err)
    return null
  }
}

export async function previewUrl(url) {
  try {
    return await request('preview-url', { url })
  } catch {
    return null
  }
}

export async function uploadFile(file) {
  const res = await fetch(`${BASE}upload`, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream', 'x-writing-desk-lang': lang(), 'x-writing-desk-name': encodeURIComponent(file.name) }, body: file })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data?.error || t('上传失败')), { retryable: res.status === 413 || res.status === 415 })
  if (!['file', 'video', 'image'].includes(data?.kind) || typeof data?.src !== 'string' || !data.src.trim()) throw new Error(t('未收到文件上传回执'))
  return data
}


export async function pickImageFile() {
  if (typeof showOpenFilePicker === 'function') {
    try {
      const [handle] = await showOpenFilePicker({ types: [{ description: t('图片'), accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp'] } }] })
      return handle.getFile()
    } catch (err) {
      if (err?.name === 'AbortError') return null
      throw err
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
}

export async function harvestText(urls) {
  return request('harvest-text', { urls })
}
