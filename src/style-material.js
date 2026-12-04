import { hasUnpublishedChange, workHasText, workState, workTitle, PUBLICATION_LABEL } from './work.js'

const MAX_ARTICLE = 20_000
const MAX_TRANSCRIPT = 20_000
const MAX_MATERIAL = 90_000
const MIN_WORK_BUDGET = 14_000
const MAX_MESSAGE = 4_000
const MAX_RULES = 10

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) parts.push(block.text.trim())
  }
  return parts.join('\n\n')
}

export function messagesFromEvents(events) {
  const rows = []
  for (const event of events ?? []) {
    if (!event || typeof event.type !== 'string') continue
    if (event.type === 'user/message') {
      const text = textOfContent(event.data?.content)
      if (text) rows.push({ role: 'user', text })
    } else if (event.type === 'assistant/message') {
      const text = textOfContent(event.data?.message?.content)
      if (text) rows.push({ role: 'assistant', text })
    }
  }
  return rows
}

function clip(text, limit) {
  const value = String(text ?? '')
  if (value.length <= limit) return value
  return `（前略）\n${value.slice(value.length - limit)}`
}

export function formatTranscript(messages, limit = MAX_TRANSCRIPT) {
  const rows = []
  for (const message of messages ?? []) {
    if (message?.role !== 'user' && message?.role !== 'assistant') continue
    const text = clip(message.text, MAX_MESSAGE).trim()
    if (!text) continue
    rows.push(`【${message.role === 'user' ? '用户' : 'AI'}】\n${text}`)
  }
  return clip(rows.join('\n\n'), limit)
}

function sourceLine(work) {
  const names = (work.sourceSnapshot ?? []).map(row => row?.title).filter(Boolean)
  if (!names.length) return ''
  return `\n来源素材:${names.join('、')}`
}

function existingStyleLines(state) {
  const lines = []
  const active = (state.styles ?? []).find(row => row.id === state.activeStyleId && !row.preset)
  if (active) lines.push(`- 当前风格卡「${active.name}」${active.summary ? `:${active.summary}` : ''}`)
  const mine = (state.styles ?? []).filter(row => !row.preset && !row.sample && row.id !== state.activeStyleId)
  if (mine.length) lines.push(`- 已有的我的风格卡:${mine.slice(0, 8).map(row => row.name).join('、')}`)
  const rules = (state.skills ?? []).filter(row => !row.sample).slice(0, MAX_RULES)
  for (const rule of rules) lines.push(`- ${rule.status === 'proposed' ? '待确认规则' : '规则'}「${rule.name}」:${String(rule.rule ?? '').slice(0, 300)}`)
  return lines.length ? `\n## 现有风格与规则（避免重复）\n${lines.join('\n')}\n` : ''
}

function workBlock(work, messages, budget) {
  const articleCap = Math.min(MAX_ARTICLE, Math.floor(budget * 0.6))
  const transcriptCap = Math.min(MAX_TRANSCRIPT, budget - articleCap)
  const published = work.published
  const current = work.current ?? {}
  const finalText = String(published?.article || current.article || '').trim()
  const lines = [
    `## 作品《${workTitle(work) || '无标题'}》`,
    `状态:${PUBLICATION_LABEL[workState(work)] ?? workState(work)}${sourceLine(work)}`,
  ]
  if (finalText) {
    lines.push(`\n### ${published ? '发布稿（用户确认的最终版本）' : '当前稿（尚未发布）'}\n${finalText.slice(0, articleCap)}`)
  } else {
    lines.push('\n### 发布稿\n（这篇作品还没有正文。）')
  }
  if (published && hasUnpublishedChange(work) && current.article && current.article.trim() && current.article.trim() !== finalText) {
    lines.push(`\n### 发布后的人工改动（当前稿，未发布）\n${String(current.article).trim().slice(0, articleCap)}`)
  }
  if (messages.length) {
    lines.push(`\n### 创作对话（用户指令与 AI 回复，已去掉工具调用）\n${formatTranscript(messages, transcriptCap)}`)
  } else {
    lines.push('\n### 创作对话\n（没有读到这篇作品的创作对话，只能依据发布稿判断。）')
  }
  return lines.join('\n')
}

export function buildStyleMaterial(state, works, readings = {}) {
  const included = (works ?? []).filter(work => work && workHasText(work))
  const budget = included.length ? Math.max(MIN_WORK_BUDGET, Math.floor(MAX_MATERIAL / included.length)) : MAX_MATERIAL
  const entries = []
  const missing = []
  const blocks = included.map(work => {
    const reading = readings[work.id] ?? {}
    const messages = Array.isArray(reading.messages) ? reading.messages : []
    const missingSession = !messages.length
    entries.push({ workId: work.id, title: workTitle(work), state: workState(work), messages: messages.length, hasTranscript: !missingSession })
    if (missingSession) missing.push({ workId: work.id, title: workTitle(work), reason: reading.error || '没有登记创作会话' })
    return workBlock(work, messages, budget)
  })
  return { material: `${existingStyleLines(state)}<material>\n${blocks.join('\n\n---\n\n')}\n</material>`, entries, missing }
}

export async function collectStyleReadings(works, sessionQuery) {
  const readings = {}
  for (const work of works ?? []) {
    const sessionIds = [...new Set((Array.isArray(work.sessionIds) ? work.sessionIds : []).filter(id => typeof id === 'string' && id))].slice(0, 8)
    if (!sessionIds.length) {
      readings[work.id] = { error: '没有登记创作会话' }
      continue
    }
    if (typeof sessionQuery?.readSession !== 'function') {
      readings[work.id] = { error: '宿主没有提供会话读取能力' }
      continue
    }
    const messages = []
    for (const sessionId of sessionIds) {
      try {
        const snapshot = await sessionQuery.readSession(sessionId)
        messages.push(...messagesFromEvents(snapshot?.events))
      } catch {}
    }
    readings[work.id] = { messages, error: messages.length ? '' : '创作会话里没有可读的文字' }
  }
  return readings
}