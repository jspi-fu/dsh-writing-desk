import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStyleMaterial, collectStyleReadings, formatTranscript, messagesFromEvents } from '../src/style-material.js'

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
  assert.deepEqual(entries[0], { workId: 'w1', title: '标题', state: 'published', messages: 2, hasTranscript: true, support: 1 })
  assert.equal(entries[1].hasTranscript, false)
  assert.equal(missing.length, 1)
  assert.equal(missing[0].workId, 'w2')
  assert.match(missing[0].reason, /宿主没有提供会话读取能力/)

  assert.match(material, /遗留发布内容（目标不明）/)
  assert.match(material, /发布稿正文/)
  assert.match(material, /通用稿 · 当前稿（未发布的改动）/)
  assert.match(material, /发布后的新句子/)
  assert.match(material, /第二篇正文/)
  assert.match(material, /【用户】\n开头太慢了/)
  assert.match(material, /【AI】\n改成先给结论/)
  assert.match(material, /没有读到这篇作品的创作对话/)
  assert.match(material, /当前风格卡「现有腔」/)
  assert.match(material, /已有的风格卡:另一张、预设腔/)
  assert.match(material, /待确认规则「待确认规则」:少用形容词/)
  assert.match(material, /<material>/)
  assert.doesNotMatch(material, /空稿/)
  assert.doesNotMatch(material, /门槛|writing_desk_add_rule|writing_desk_add_style|activate|风格卡名字/)
})

test('buildStyleMaterial 没有可读作品时仍返回空材料', () => {
  const { material, entries, missing } = buildStyleMaterial({ styles: [], skills: [] }, [], {})
  assert.deepEqual(entries, [])
  assert.deepEqual(missing, [])
  assert.match(material, /<material>\n\n<\/material>/)
})

test('历史目标成功但正文缺失时保留成功事实并标明发布材料缺口', () => {
  const historical = work({
    published: undefined,
    publication: { status: 'published', targets: { zhihu: { draftId: 'zhihu', dispatchSequence: 8, publishedAt: '2026-11-02T00:00:00.000Z' } } },
  })
  const readings = { w1: { messages: [{ role: 'user', text: '我改过这篇' }] } }
  const result = buildStyleMaterial({}, [historical], readings)
  assert.equal(result.entries[0].support, 1)
  assert.equal(result.missing.length, 1)
  assert.equal(result.missing[0].targetId, 'zhihu')
  assert.match(result.missing[0].reason, /成功.*发布正文缺失/)
  assert.match(result.material, /知乎.*成功.*发布正文缺失/)
  assert.match(result.material, /已有发布事实，缺少可比较正文/)
  assert.doesNotMatch(result.material, /尚未发布/)

  historical.current.article = ''
  const withoutCurrent = buildStyleMaterial({}, [historical], readings)
  assert.equal(withoutCurrent.entries.length, 1)
  assert.equal(withoutCurrent.missing[0].targetId, 'zhihu')
  assert.match(withoutCurrent.material, /我改过这篇/)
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

test('collectStyleReadings 汇总所有稿件会话，不将旧作品级线索重复读取，部分缺失保留原因', async () => {
  const sessions = Array.from({ length: 10 }, (_, index) => `s${index + 1}`)
  const multiple = work({
    sessionIds: ['legacy', 's1'],
    draftSessionIds: sessions,
    variants: { weixin: { current: { article: '平台稿' }, sessionIds: ['variant', 's2'] } },
  })
  const asked = []
  const readings = await collectStyleReadings([multiple], {
    readSession: async id => {
      asked.push(id)
      if (id === 's8') throw new Error('缺失文件')
      return { events: [{ type: 'user/message', data: { content: [{ type: 'text', text: id }] } }] }
    },
  })
  assert.deepEqual(new Set(asked), new Set([...sessions, 'legacy', 'variant']))
  assert.equal(asked.length, 12)
  assert.equal(readings.w1.messages.length, 11)
  assert.match(readings.w1.error, /s8/)
  const result = buildStyleMaterial({}, [multiple], readings)
  assert.equal(result.entries[0].hasTranscript, true)
  assert.match(result.missing[0].reason, /s8/)
})
