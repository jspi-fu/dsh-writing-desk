// 会话连接单例(ADR 0006):工作台与 DSH 创作会话之间唯一的桥。
// 两头都是宿主注入的能力,插件自己不持有会话——
// - 接驳条(dock.jsx)挂载时经 setComposer 注册 inputActions.setDraft 与草稿镜像;
// - index.jsx 经 ctx.inject(['uiWorkspace']) 软依赖注入 startSession。
// 其余模块(canvas/capsule/editor/style)只调这里的函数,不直接碰宿主对象。
import { resolveProduceInput } from '../src/produce-input.js'
import { workTitle } from '../src/work.js'
import { getDesk, linkWorkSession, toast } from './desk.js'
import { t } from './i18n.js'

const PRESET_WRITING = 'writing'
// 会话移交只发两样东西:skill 手势 + 引用签(ADR 0028)。指令住在 skill 里,材料住在签里。
const GESTURE_CRAFT = '/writing-desk-craft'
const GESTURE_DISTILL = '/writing-desk-distill'

// dock 注册进来的输入面:setDraft 替换整段草稿,getDraft 读最近一次渲染的草稿镜像
let composer = null
// dock 注册的矩形读取器:画布拖拽据此判断松手是否落在接驳条上
let dockRect = null
// index.jsx 注入的 uiWorkspace(拿不到时 openWritingSession 降级为 toast)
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

/** 指针落点是否在接驳条上:画布拖拽在松手时用它让位,不做移出胶囊等副作用。 */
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
  } catch { /* 宿主环境没有 window 时静默 */ }
}

/** 画布指针拖拽开始:接驳条据此淡入为落点提示。 */
export function startRefDrag(ids) {
  dispatchRefEvent('wd-ref-dragstart', ids)
}

/** 拖拽结束(落点由 dock 自己判断);dock 未接住时一切回落原状。 */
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
  // 字符串/数组 = 单个或多个灵感 ID(画布拖拽、右键);对象 = { itemIds?, capsuleIds? }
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
  // 胶囊已整体引用的成员不再单列,避免同一素材出现两次
  const items = sourceIds
    .filter(id => !covered.has(id))
    .map(id => byId.get(id))
    .filter(Boolean)
    .map(item => ({ kind: 'item', id: item.id, title: item.title || t('无标题') }))
  return { items, capsules: capsules.map(c => ({ kind: 'capsule', id: c.id, name: c.name, count: c.itemIds.length })), sourceIds }
}

/** 作品引用行:会话据此知道该把正文写回哪篇(ADR 0013),不能只靠素材反查。 */
export function workRefLine(workId) {
  if (!workId) return ''
  const work = (getDesk().state?.works ?? []).find(row => row.id === workId)
  if (!work) return ''
  return `[${t('作品')}] 《${workTitle(work)}》(${workId})`
}

/** 引用块文本:每行一条,引用是指针——只放标题与 ID,正文由会话经 read 工具取。 */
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

/**
 * 开创作会话并预填引用块,不自动 submit。
 * 经 uiWorkspace.startSession(空 workspace = 当前工作区)开会话,prompt 预填、
 * whenDraftExists: 'append' 保证已有草稿原样保留。
 */
/** 把素材条目写成参考项目的上下文骨架:标题、来源/链接/文件、标签,再接正文。 */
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

/** 复制给 AI:整段上下文进剪贴板,不依赖宿主会话。 */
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

/**
 * 引用签的统一构造:每条素材一个 insertQuote(text, summary)。
 * 「添加到当前会话」与「创作」用同一套签面,输入框里看到的是同一种渲染。
 */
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

/**
 * 作品引用签:签名带作品 ID 与创作会话号——会话据此现读材料,summary 只在输入框里展开给人看。
 */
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

/**
 * 风格卡签(ADR 0029):选了已有卡就带上 st- 开头的 ID,会话据此在这张卡上迭代;
 * 只给了名字(新建)就只带名字。名字与 ID 都是数据不是指令,占一枚签,不给 prompt 加句子。
 */
function styleCardPayload(style) {
  const id = typeof style?.id === 'string' ? style.id.trim() : ''
  const name = String(style?.name ?? '').trim().slice(0, 40)
  if (!id) return name ? [{ text: `[${t('风格卡名字')}] ${name}`, summary: { label: t('风格卡名字'), title: name } }] : []
  return [{
    text: `[${t('风格卡')}] 「${name || t('未命名')}」(${id})`,
    summary: { label: t('风格卡'), title: name || t('未命名'), detail: t('在这张卡上迭代') },
  }]
}

/** 材料签:贴进来的正文整段进签名,文件只给名字与路径;输入框里只看得见一枚签。 */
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

/**
 * 开一个风格会话:prompt 只有 skill 手势,材料与指针走引用签。
 * 与「创作」同一条路:startSession 只收纯文本,引用签等新会话的接驳条挂载后由 dock 补插;
 * 读不到输入面的旧宿主退回纯文本指针行,材料同样由会话现读。
 */
function startStyleSession(payload, success) {
  if (!payload.length) return failure(t('没有可提炼的内容'))
  return startHandoff({ gesture: GESTURE_DISTILL, payload, plain: payload.map(row => row.text).join('\n\n'), success })
}

/**
 * 从作品提炼(ADR 0014):签名里带作品 ID 与会话号,会话经 writing_desk_style_material 现读材料。
 * 第二参是风格卡(已有卡带 ID 表示迭代,只给名字表示新建),不给就由会话起名。
 */
export function openStyleSessionFromWorks(workIds, style = null) {
  const ids = (Array.isArray(workIds) ? workIds : []).filter(id => typeof id === 'string' && id)
  if (!ids.length) { toast(t('先勾一篇作品')); return false }
  return startStyleSession([...styleWorkPayload(ids), ...styleCardPayload(style)], t('已打开风格会话,作品放在了输入框'))
}

/** 贴内容 / 贴链接:材料整段进一枚引用签,不往 prompt 里塞正文。 */
export function openStyleSession(text, style = null, files = []) {
  return startStyleSession([...styleMaterialPayload(text, files), ...styleCardPayload(style)], t('已打开风格会话,材料放在了输入框'))
}
