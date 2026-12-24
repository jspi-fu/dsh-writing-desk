import { allSessionIds, draftIds, draftLabel, draftOf, GENERAL_DRAFT, publishedEntries, workHasText, workState, workTitle, PUBLICATION_LABEL } from './work.js'

const MAX_ARTICLE = 20_000
const MAX_TRANSCRIPT = 20_000
const MAX_MATERIAL = 90_000
const MIN_WORK_BUDGET = 14_000
const MAX_MESSAGE = 4_000
const MAX_RULES = 10

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content.filter(block => block?.type === 'text' && typeof block.text === 'string' && block.text.trim()).map(block => block.text.trim()).join('\n\n')
}

export function messagesFromEvents(events) {
  const rows = []
  for (const event of events ?? []) {
    if (event?.type === 'user/message') {
      const text = textOfContent(event.data?.content)
      if (text) rows.push({ role: 'user', text })
    } else if (event?.type === 'assistant/message') {
      const text = textOfContent(event.data?.message?.content)
      if (text) rows.push({ role: 'assistant', text })
    }
  }
  return rows
}

function clip(text, limit) {
  const value = String(text ?? '')
  return value.length > limit ? `（前略）\n${value.slice(value.length - limit)}` : value
}

export function formatTranscript(messages, limit = MAX_TRANSCRIPT) {
  const rows = []
  for (const message of messages ?? []) {
    if (message?.role !== 'user' && message?.role !== 'assistant') continue
    const text = clip(message.text, MAX_MESSAGE).trim()
    if (text) rows.push(`${message.sessionId ? `会话:${message.sessionId}\n` : ''}【${message.role === 'user' ? '用户' : 'AI'}】\n${text}`)
  }
  return clip(rows.join('\n\n'), limit)
}

function sourceLine(work) {
  const names = (work.sourceSnapshot ?? []).map(row => row?.title).filter(Boolean)
  return names.length ? `\n来源素材:${names.join('、')}` : ''
}

function existingStyleLines(state) {
  const lines = []
  const active = (state.styles ?? []).find(row => row.id === state.activeStyleId && !row.sample)
  if (active) lines.push(`- 当前风格卡「${active.name}」${active.summary ? `:${active.summary}` : ''}`)
  const mine = (state.styles ?? []).filter(row => !row.sample && row.id !== state.activeStyleId)
  if (mine.length) lines.push(`- 已有的风格卡:${mine.slice(0, 8).map(row => row.name).join('、')}`)
  for (const proposal of Object.values(state.styleProposals ?? {}).slice(0, 8)) {
    const existing = (state.styles ?? []).find(row => row.id === proposal.styleId)
    lines.push(`- 待接受风格「${proposal.fields?.name || existing?.name || '未命名'}」:${proposal.fields?.summary ?? '候选更新'}`)
  }
  for (const rule of (state.skills ?? []).filter(row => !row.sample).slice(0, MAX_RULES)) {
    lines.push(`- ${rule.status === 'proposed' ? '待确认规则' : '规则'}「${rule.name}」:${String(rule.rule ?? '').slice(0, 300)}`)
  }
  return lines.length ? `\n## 现有风格与规则（避免重复）\n${lines.join('\n')}\n` : ''
}

function articleRecords(work, targets) {
  const published = publishedEntries(work)
  const entries = published.filter(entry => String(entry.snapshot?.article ?? '').trim())
  const groups = new Map()
  const add = (article, label) => {
    const text = String(article ?? '').trim()
    if (!text) return
    if (!groups.has(text)) groups.set(text, { text, labels: [] })
    groups.get(text).labels.push(label)
  }
  for (const entry of entries) {
    add(entry.snapshot.article, entry.legacy
      ? '遗留发布内容（目标不明）'
      : `发布稿 · ${entry.targetId} · ${draftLabel(entry.draftId ?? entry.snapshot.draftId ?? GENERAL_DRAFT, targets)}`)
  }
  for (const draftId of draftIds(work)) {
    const current = draftOf(work, draftId)
    const samePublished = entries.some(entry => String(entry.snapshot?.article ?? '').trim() === String(current?.article ?? '').trim())
    const status = samePublished ? '与发布正文相同' : entries.length ? '未发布的改动' : published.length ? '已有发布事实，缺少可比较正文' : '尚未发布'
    add(current?.article, `${draftLabel(draftId, targets)} · 当前稿（${status}）`)
  }
  return [...groups.values()]
}

function publicationGaps(work, targets) {
  return publishedEntries(work).filter(entry => !String(entry.snapshot?.article ?? '').trim()).map(entry => ({
    workId: work.id,
    title: workTitle(work),
    targetId: entry.targetId,
    reason: `${entry.targetId ? draftLabel(entry.targetId, targets) : '遗留发布'}已成功，发布正文缺失`,
  }))
}

function workBlock(work, reading, budget, targets) {
  const records = articleRecords(work, targets)
  const articleCap = Math.min(MAX_ARTICLE, Math.floor(budget * 0.6 / Math.max(1, records.length)))
  const transcriptCap = Math.min(MAX_TRANSCRIPT, Math.floor(budget * 0.4))
  const messages = reading.messages ?? []
  const lines = [
    `## 作品《${workTitle(work) || '无标题'}》`,
    `作品 ID:${work.id} · support:1`,
    `状态:${PUBLICATION_LABEL[workState(work)] ?? workState(work)}${sourceLine(work)}`,
  ]
  for (const gap of publicationGaps(work, targets)) lines.push(`\n发布材料缺失:${gap.reason}`)
  for (const record of records) {
    lines.push(`\n### ${record.labels.join('；')}\n${record.text.slice(0, articleCap)}${record.text.length > articleCap ? `\n（正文截断，已提供前 ${articleCap} / ${record.text.length} 字。）` : ''}`)
  }
  if (messages.length) {
    lines.push(`\n### 创作对话（用户指令与 AI 回复，已去掉工具调用）\n${formatTranscript(messages, transcriptCap)}`)
  } else {
    lines.push('\n### 创作对话\n（没有读到这篇作品的创作对话，只能依据已读稿件判断。）')
  }
  if (reading.error) lines.push(`\n对话材料缺失:${reading.error}`)
  return lines.join('\n')
}

export function buildStyleMaterial(state, works, readings = {}) {
  const targets = { cms: state.knownSites ?? [] }
  const unique = new Map((works ?? []).filter(Boolean).map(work => [work.id, work]))
  const included = [...unique.values()].filter(work => workHasText(work) || publishedEntries(work).length)
  const budget = included.length ? Math.max(MIN_WORK_BUDGET, Math.floor(MAX_MATERIAL / included.length)) : MAX_MATERIAL
  const entries = []
  const missing = []
  const blocks = included.map(work => {
    const reading = readings[work.id] ?? {}
    const messages = Array.isArray(reading.messages) ? reading.messages : []
    entries.push({ workId: work.id, title: workTitle(work), state: workState(work), messages: messages.length, hasTranscript: Boolean(messages.length), support: 1 })
    missing.push(...publicationGaps(work, targets))
    if (reading.error || !messages.length) missing.push({ workId: work.id, title: workTitle(work), reason: reading.error || '没有登记创作会话' })
    return workBlock(work, { ...reading, messages }, budget, targets)
  })
  return { material: `${existingStyleLines(state)}<material>\n${blocks.join('\n\n---\n\n')}\n</material>`, entries, missing }
}

export async function collectStyleReadings(works, sessionQuery) {
  const readings = {}
  const sessions = new Map()
  for (const work of works ?? []) {
    const sessionIds = allSessionIds(work)
    if (!sessionIds.length) {
      readings[work.id] = { error: '没有登记创作会话' }
      continue
    }
    if (typeof sessionQuery?.readSession !== 'function') {
      readings[work.id] = { error: '宿主没有提供会话读取能力' }
      continue
    }
    const messages = []
    const unavailable = []
    for (const sessionId of sessionIds) {
      if (!sessions.has(sessionId)) {
        try {
          const snapshot = await sessionQuery.readSession(sessionId)
          sessions.set(sessionId, messagesFromEvents(snapshot?.events).map(message => ({ ...message, sessionId })))
        } catch {
          sessions.set(sessionId, null)
        }
      }
      const rows = sessions.get(sessionId)
      if (rows?.length) messages.push(...rows)
      else unavailable.push(sessionId)
    }
    const error = unavailable.length ? `没有读到会话文字:${unavailable.join('、')}` : messages.length ? '' : '创作会话里没有可读的文字'
    readings[work.id] = { messages, error }
  }
  return readings
}
