import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { beforeAll, afterAll, expect, it, vi } from 'vitest'

vi.mock('@wechatsync/core', async () => ({
  ...(await import('../../core/src/lib/turndown')),
  WEIXIN_LIMITS: { titleMax: 64, bodyMax: 30000, digestMax: 120, coverTextMax: 40, coverRatios: [2.35, 1] },
  XIAOHONGSHU_LIMITS: { titleMax: 20, bodyMax: 1000, tagsMax: 10, imagesMin: 1, imagesMax: 18, coverRatios: [0.75] },
}))
vi.mock('../src/bridge/client', () => ({ startBridgeClient() {}, bridgeClient: { setBackgroundActive: vi.fn() } }))
vi.mock('../src/background/sync-service', () => ({}))
vi.mock('../src/adapters', () => ({ checkAllPlatformsAuth: async () => [] }))
vi.mock('../src/lib/reader', () => ({ extractArticle: vi.fn() }))
vi.mock('../src/lib/logger', () => ({
  createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
}))

const requireCore = createRequire(resolve(__dirname, '../../core/package.json'))
const { parseHTML } = requireCore('linkedom') as typeof import('linkedom')
const url = 'https://mp.weixin.qq.com/s/fixture'
const { document: page, Node } = parseHTML('<html><head><title>Public article</title></head><body><h1 id="activity-name">Public article</h1><div id="js_content"><p>Before.</p><p><strong>Chosen.</strong></p><p>After.</p></div></body></html>')
const getSelection = vi.fn()
type Reply = { ok: boolean; entry: { body: string; captureMethod: string } }
type Listener = (message: { type: string }, sender: object, reply: (response: any) => void) => void
let background: Listener
const messages: string[] = []
const sendMessage = vi.fn()

beforeAll(async () => {
  const addListener = vi.fn<(listener: Listener) => void>()
  const event = { addListener: vi.fn() }
  vi.stubGlobal('chrome', {
    runtime: { onMessage: { addListener }, onInstalled: event, onStartup: event },
    alarms: { create() {}, onAlarm: event },
    sidePanel: { setPanelBehavior: async () => {} },
    declarativeNetRequest: { getDynamicRules: async () => [] },
    storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, onChanged: event },
    tabs: {
      query: async () => [{ id: 1, windowId: 1, active: true, url }],
      sendMessage,
      onActivated: event,
      onUpdated: event,
    },
    windows: { onFocusChanged: event },
    webNavigation: { onHistoryStateUpdated: event },
  })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', { location: new URL(url), getSelection })
  vi.stubGlobal('Node', Node)
  vi.stubGlobal('NodeFilter', { SHOW_COMMENT: 128 })
  await import('../src/background/index')
  background = addListener.mock.calls[0][0]
  await import('../src/content/extractor')
  await import('../src/content/weixin')
  const content = addListener.mock.calls.slice(1).map(([listener]) => listener)
  sendMessage.mockImplementation(async (_tabId, message) => {
    messages.push(message.type)
    const reply = vi.fn()
    for (const listener of content) listener(message, {}, reply)
    expect(reply.mock.calls.length).toBeLessThanOrEqual(1)
    return reply.mock.calls[0]?.[0]
  })
})

afterAll(() => vi.unstubAllGlobals())

function capture() {
  messages.length = 0
  return new Promise<Reply>(resolve => background({ type: 'STASH_EXTRACT' }, {}, resolve))
}

it('captures just the selected WeChat text without requesting the full page', async () => {
  const start = page.querySelector('strong')!
  getSelection.mockReturnValue({
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ startContainer: start, comparePoint: () => -1, cloneContents: () => start.cloneNode(true) }),
  })
  expect(await capture()).toMatchObject({ ok: true, entry: { body: '**Chosen.**', captureMethod: 'selection' } })
  expect(messages).toEqual(['EXTRACT_SELECTION'])
})

it('falls back to the dedicated WeChat article extractor for an empty selection', async () => {
  getSelection.mockReturnValue({ isCollapsed: true, rangeCount: 0 })
  expect(await capture()).toMatchObject({ ok: true, entry: { body: 'Before.\n\n**Chosen.**\n\nAfter.', captureMethod: 'page' } })
  expect(messages).toEqual(['EXTRACT_SELECTION', 'EXTRACT_ARTICLE'])
})
