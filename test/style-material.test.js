import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStyleMaterial, collectStyleReadings, formatTranscript, messagesFromEvents } from '../src/style-material.js'

/** 一篇有正文的作品;默认已发布、没有未发布改动。 */
function work(over = {}) {
  return {
    id: 'w1',
    sourceItemIds: ['i1'],
    sourceCapsuleIds: [],
    sourceSnapshot: [{ itemId: 'i1', title: '灵感一', kind: 'note' }],
    current: { title: '标题', article: '当前稿正文', rev: 2 },
    published: { title: '标题', article: '发布稿正文' },
    publication: { status: 'published' },
    sessionIds: ['s1'],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-02T00:00:00.000Z',
    ...over,
  }
}

test('messagesFromEvents 只取用户与 AI 的文字,丢掉工具调用与系统事件', () => {
  const events = [
    { type: 'user/message', data: { content: [
      { type: 'text', text: '开头太慢了' },
      { type: 'tool-call', name: 'writing_desk_read', input: {} },
    ] } },
    { type: 'assistant/thinking', data: { text: '想一想' } },
    { type: 'assistant/message', data: { message: { content: [
      { type: 'text', text: '改成先给结论。' },
      { type: 'tool-result', output: '不该进材料' },
    ] } } },
    { type: 'tool/result', data: { output: '也不该进材料' } },
    { type: 'user/message', data: { content: [
      { type: 'text', text: '第二段再具体一点。' },
    ] } },
  ]
  assert.deepEqual(messagesFromEvents(events), [
    { role: 'user', text: '开头太慢了' },
    { role: 'assistant', text: '改成先给结论。' },
    { role: 'user', text: '第二段再具体一点。' },
  ])
  // 没有 content 的系统/空消息直接跳过
  assert.deepEqual(messagesFromEvents([{ type: 'user/message' }, null]), [])
})

test('formatTranscript 标出说话人,并从前面截断超长材料', () => {
  const text = formatTranscript([
    { role: 'user', text: '先给结论' },
    { role: 'assistant', text: '好' },
  ])
  assert.match(text, /【用户】\n先给结论/)
  assert.match(text, /【AI】\n好/)

  const clipped = formatTranscript([{ role: 'user', text: '前'.repeat(200) + '后'.repeat(50) }], 50)
  assert.ok(clipped.startsWith('（前略）\n'))
  assert.ok(clipped.endsWith('后'.repeat(50)))
  assert.ok(!clipped.includes('前前前'))
})

test('buildStyleMaterial 带上发布稿、发布后改动与创作对话;判断标准留在 skill 里', () => {
  const published = work({
    id: 'w1',
    current: { title: '标题', article: '发布后的新句子', rev: 3 },
    published: { title: '标题', article: '发布稿正文' },
    publication: { status: 'published' },
    sessionSnapshot: undefined,
    sourceSnapshot: [{ itemId: 'i1', title: '灵感一', kind: 'note' }],
  })
  const noTranscript = work({
    id: 'w2',
    current: { title: '第二篇', article: '第二篇正文', rev: 1 },
    published: undefined,
    publication: { status: 'draft' },
    sourceSnapshot: [{ itemId: 'i2', title: '灵感二', kind: 'note' }],
    sessionIds: [],
  })
  const empty = work({
    id: 'w3',
    current: { title: '空稿', article: '   ', rev: 1 },
    published: undefined,
    publication: { status: 'draft' },
    sessionIds: [],
  })
  const state = {
    activeStyleId: 's1',
    styles: [
      { id: 's1', name: '现有腔', summary: '短句、先给结论' },
      { id: 's2', name: '另一张', summary: '口语' },
      { id: 'p1', name: '预设腔', preset: true },
    ],
    skills: [
      { name: '开头规则', rule: '开头先给结论。', status: 'active' },
      { name: '待确认规则', rule: '少用形容词。', status: 'proposed' },
    ],
  }
  const readings = {
    w1: { messages: [
      { role: 'user', text: '开头太慢了' },
      { role: 'assistant', text: '改成先给结论' },
    ] },
    w2: { error: '宿主没有提供会话读取能力' },
  }
  const { material, entries, missing } = buildStyleMaterial(state, [published, noTranscript, empty], readings)

  assert.equal(entries.length, 2, '没有正文的作品不进材料')
  assert.deepEqual(entries[0], { workId: 'w1', title: '标题', state: 'published', messages: 2, hasTranscript: true })
  assert.equal(entries[1].hasTranscript, false)
  assert.equal(missing.length, 1)
  assert.equal(missing[0].workId, 'w2')
  assert.match(missing[0].reason, /宿主没有提供会话读取能力/)

  assert.match(material, /发布稿（用户确认的最终版本）/)
  assert.match(material, /发布稿正文/)
  assert.match(material, /发布后的人工改动（当前稿，未发布）/)
  assert.match(material, /发布后的新句子/)
  assert.match(material, /第二篇正文/)
  assert.match(material, /【用户】\n开头太慢了/)
  assert.match(material, /【AI】\n改成先给结论/)
  assert.match(material, /没有读到这篇作品的创作对话，只能依据发布稿判断/)
  assert.match(material, /当前风格卡「现有腔」/)
  assert.match(material, /已有的我的风格卡:另一张/)
  assert.match(material, /待确认规则「待确认规则」:少用形容词/)
  assert.match(material, /<material>/)
  assert.doesNotMatch(material, /预设腔|空稿/)
  // 材料只给材料:指令、字段形状、卡名都归 skill 与工具,不再往 prompt 里塞散文(ADR 0028)
  assert.doesNotMatch(material, /门槛|writing_desk_add_rule|writing_desk_add_style|activate|风格卡名字/)
})

test('buildStyleMaterial 没有可读作品时仍返回空材料', () => {
  const { material, entries, missing } = buildStyleMaterial({ styles: [], skills: [] }, [], {})
  assert.deepEqual(entries, [])
  assert.deepEqual(missing, [])
  assert.match(material, /<material>\n\n<\/material>/)
})

test('collectStyleReadings 按作品会话现读对话,读不到的记进 missing 原因', async () => {
  const readable = work({ id: 'w1', sessionIds: ['s1', 's1', 's2'] })
  const noSessions = work({ id: 'w2', sessionIds: [] })
  const asked = []
  const sessionQuery = {
    readSession: async (id) => {
      asked.push(id)
      if (id === 's2') throw new Error('读不到')
      return { events: [{ type: 'user/message', data: { content: [{ type: 'text', text: `来自 ${id} 的要求` }] } }] }
    },
  }
  const readings = await collectStyleReadings([readable, noSessions], sessionQuery)
  assert.deepEqual(asked, ['s1', 's2'], '同一会话只读一次;单篇读不到不挡其余会话')
  assert.equal(readings.w1.messages.length, 1)
  assert.match(readings.w2.error, /没有登记创作会话/)

  const withoutHost = await collectStyleReadings([readable], undefined)
  assert.match(withoutHost.w1.error, /宿主没有提供会话读取能力/)
})
