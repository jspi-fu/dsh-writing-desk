// 浏览器侧的状态：Host 状态的本地镜像，加上只属于界面的选中、视图等。
// 成稿发生在 DSH 创作会话(ADR 0006),这里只剩数据镜像、路由调用与界面状态。
import React from 'react'
import { lang, setLanguagePreference, t } from './i18n.js'
import { deleteWorkDraft } from './work-save.js'

const BASE = 'writing-desk/'

let snapshot = {
  state: null, canUndo: false, error: null,
  view: 'home', workId: null, query: '', kindFilter: 'all',
  // 灵感墙自己的一行筛选:搜索、排序、标签抽屉,和内容页的 query 不共用
  wallQuery: '', wallSort: 'new', wallTagsOpen: false, capsuleAdd: null,
  capsuleId: null, tagFilter: null, selection: null, menu: null,
  settings: null, settingsOpen: false, toast: null, capture: null, dialog: null,
  // 风格页的提炼面板:哪个页签打开着,以及从发布处带过来的作品(ADR 0028)
  distill: null, distillWorkIds: null,
}
// getSnapshot 稳定性:useDesk 选择器缺字段时回落到这同一个数组引用,
// 每次返回新 [] 会让 useSyncExternalStore 认为快照一直在变,触发 React #185 无限渲染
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

async function request(path, body) {
  const res = await fetch(BASE + path, body === undefined ? { headers: { 'x-writing-desk-lang': lang() } } : {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-writing-desk-lang': lang() }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // 冲突(409)要靠 status 与 data.rev 区分「在别处更新过」,不能只留一句话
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
    // 先读设置拿到语言偏好，示例数据按这个语言返回
    const settings = await request('settings')
    setLanguagePreference(settings.language)
    const data = await request('state')
    setDesk({ settings, state: data.state, canUndo: data.canUndo, error: null })
  } catch (err) {
    setDesk({ error: err.message })
  }
}

/**
 * 只要最新状态、不动设置与界面状态。提醒横幅每 30 秒用它把别处的改动同步过来
 * (跨窗口 + 会话写回都靠这个 3 秒轮询之外的补拉),失败静默——提醒丢一次不致命,
 * 下一次 tick 会重来,不要用 toast 打断用户。
 */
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
    // 整批失败时没有产生撤销记录,canUndo 保持原值——否则 Ctrl+Z 撤的是上一条无关操作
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
  // 点卡=编辑:所有素材都进统一编辑对话框(ADR 0007),没有第二种打开方式
  setDesk({ capture: { mode: 'edit', id } })
}

// 作品编辑器(ADR 0014/0015):作品的唯一人工入口。素材本身仍走统一编辑对话框(ADR 0007)。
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
  return (state?.works ?? []).find(work => work.id === workId)?.current?.rev ?? 0
}

// 已读水位:作品 id → 打开时看到的 rev。只服务作品页那个「会话又写回了一版」的细环,
// 不再有签收动作(ADR 0023)。键名沿用旧称 writing-desk-intake——改名等于把所有人已读水位清零。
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
  try { localStorage.setItem('writing-desk-intake', JSON.stringify(seen)) } catch { /* 隐私模式等存不进就当作没看过 */ }
}

// 胶囊对话框:重命名、看成员、解散
export function openCapsule(id) {
  setDesk({ capsuleId: id })
}

export function closeCapsule() {
  setDesk({ capsuleId: null })
}

// 右键菜单:一个全局实例,坐标相对 .md-root,避免被画布/浮层的容器裁掉
export function openMenu(at, items) {
  setDesk({ menu: { x: at.x, y: at.y, anchor: at.anchor ?? null, align: at.align ?? 'end', items } })
}

export function closeMenu() {
  setDesk({ menu: null })
}

// 画布多选:Shift+点选灵感或胶囊,凑一批引用到对话;清除后收回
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

// 交接三件套:保存文件夹 / 打开文件夹 / 导出发布包,都落在 Host 的 work/* 路由上(ADR 0013)
export async function pickFolder(initial = '') {
  try {
    return await request('pick-folder', { initial })
  } catch (err) {
    report(err)
    return { canceled: true }
  }
}

// 发布交接(工单 #9):浏览器侧渲染 HTML 后写 outbox,回执由 host 消化成发布记录。

// 投递目标(ADR 0017):扩展上报的登录态与自建站快照;读不到就返回 null,
// 发布对话框退回静态平台表。只读,不写 Store。
export async function fetchDispatchTargets() {
  try {
    const data = await request('bridge/targets')
    return data?.targets ?? null
  } catch {
    return null
  }
}

// 一键投递(ADR 0009/0012):发布包导出后把任务写进 outbox,本地助手(NM)分片下发浏览器扩展,
// 扩展只到草稿箱;回执由 host 消化成 publication.dispatches,成功即发布(ADR 0023)。
// html 与 snapshot 都由编辑器侧按同一份当前稿渲染/采集后送来(ADR 0024):宿主不渲染。
export async function dispatchPublish(id, platforms, html, snapshot, extras) {
  try {
    const body = { id, platforms }
    if (typeof html === 'string' && html) body.html = html
    if (snapshot && typeof snapshot === 'object') body.snapshot = snapshot
    // 封面/摘要这类不入作品字段的载荷走顶层 extras(ADR 0026):放进 snapshot 会被
    // 宿主的字段白名单剥掉,根本到不了发布任务。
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

// 成稿(ADR 0013):点「成稿」当场建一篇空作品;同一批素材可反复成稿,旧作品都留着。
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

// 自动保存(ADR 0014):只写当前稿、静默;409 原样交给编辑器弹冲突横幅,绝不擅自覆盖。
export async function saveWorkFields(workId, fields, { silent = true } = {}) {
  try {
    if (!Number.isSafeInteger(fields.rev) || fields.rev < 0 || !Number.isSafeInteger(fields.rev + 1)) throw new Error(t('提交未确认，请先核对'))
    const data = await request('ops', { ops: [{ op: 'update_work', id: workId, ...fields }], label: t('保存作品'), undoable: false })
    const rev = Array.isArray(data?.state?.works) && data.state.works.find(row => row?.id === workId)?.current?.rev
    const conflict = data?.conflicts?.[0]
    if (Array.isArray(data?.conflicts) && data.conflicts.length === 1 && Array.isArray(data.errors) && data.errors.length
      && Array.isArray(data.receipts) && !data.receipts.length && Number.isSafeInteger(rev) && rev >= 0 && rev !== fields.rev && rev === conflict?.rev) {
      setDesk({ state: data.state })
      return { ok: false, conflict: true, rev, message: conflict.message }
    }
    workReceipt(data, workId)
    if (rev !== fields.rev + 1) throw new Error(t('提交未确认，请先核对'))
    setDesk({ state: data.state })
    return { ok: true, rev }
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

// 手动归档(ADR 0023):「这篇我不打算发了」。归档是派生视图,这一下只写 archivedAt,
// 不碰当前稿、不动 rev,所以也不需要乐观锁。
export async function archiveWork(workId) {
  const data = await dispatchOps([{ op: 'archive_work', id: workId }], { label: t('归档作品') })
  return Boolean(data && !data.errors?.length)
}

// 创作会话指针(ADR 0014):只存 ID;风格学习靠它回读转录。丢一次不致命,静默。
export async function linkWorkSession(workId, sessionId) {
  if (!workId || !sessionId) return
  try {
    await request('ops', { ops: [{ op: 'link_work_session', id: workId, sessionId }], label: t('记录创作会话'), undoable: false })
  } catch { /* 指针只是风格学习的线索,失败不打断创作 */ }
}

// 设置页桥接区块:读 NM 配对状态与队列计数。
export async function fetchBridgeStatus() {
  return request('bridge/status')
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

// 粘链接时的预读:只取标题/简介/封面/站点名,不落库。
// 用户可能还在打半个地址,失败就静默返回 null,不弹错。
export async function previewUrl(url) {
  try {
    return await request('preview-url', { url })
  } catch {
    return null
  }
}

export async function uploadFile(file) {
  // 文件名走请求头,Host 靠扩展名决定收不收(图片/视频之外的文档也能收)
  const res = await fetch(`${BASE}upload`, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream', 'x-writing-desk-lang': lang(), 'x-writing-desk-name': encodeURIComponent(file.name) }, body: file })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data?.error || t('上传失败')), { retryable: res.status === 413 || res.status === 415 })
  if (!['file', 'video', 'image'].includes(data?.kind) || typeof data?.src !== 'string' || !data.src.trim()) throw new Error(t('未收到文件上传回执'))
  return data
}

// 收下(粘贴/拖入)在 take-in.js:去重、批量落库与落点都在那边,desk.js 只留上传原语。

/** 系统文件选择器挑一张图:设置页上传头像用;取消返回 null。 */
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
  // 没有文件系统访问 API 的环境退回 <input type=file>:临时对象,选完即弃
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
}

// 只抓正文不调模型(ADR 0006):风格提炼的文字由这里取,之后投给创作会话。
export async function harvestText(urls) {
  return request('harvest-text', { urls })
}
