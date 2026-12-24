import { beforeEach, describe, expect, it, vi } from 'vitest'
import { JuejinAdapter } from '../juejin'
import type { RuntimeInterface } from '../../../runtime/interface'
import type { Article, HeaderRule } from '../../../types'

const article: Article = {
  title: '测试标题',
  markdown: '# 正文',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

function createRuntime() {
  const fetch = vi.fn(async (url: string): Promise<Response> => {
    if (url.endsWith('/sys/token')) {
      return new Response(null, {
        headers: { 'x-ware-csrf-token': '0,test-csrf,86370000,success,session' },
      })
    }
    if (url.endsWith('/article_draft/create')) {
      return json({ err_no: 0, data: { id: 'draft-1' } })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  const headerRules = {
    add: vi.fn(async (_rule: HeaderRule) => 'rule-test'),
    remove: vi.fn(async (_id: string) => {}),
    clear: vi.fn(async () => {}),
  }
  const runtime = { type: 'extension', fetch, headerRules } as unknown as RuntimeInterface
  return { runtime, fetch, headerRules }
}

function draftBody(fetch: ReturnType<typeof createRuntime>['fetch']) {
  const call = fetch.mock.calls.find(([url]) => url.endsWith('/article_draft/create'))!
  return JSON.parse(call[1]!.body as string)
}

describe('JuejinAdapter draft metadata', () => {
  let adapter: JuejinAdapter
  let port: ReturnType<typeof createRuntime>

  beforeEach(async () => {
    adapter = new JuejinAdapter()
    port = createRuntime()
    await adapter.init(port.runtime)
  })

  it('上传封面并把折叠后的摘要写入草稿', async () => {
    const upload = vi.spyOn(adapter as any, 'uploadImageByUrl').mockResolvedValue({
      url: 'https://imagex.example.com/cover.png',
    })
    const summary = `  ${'长'.repeat(120)}  \n  摘要  `

    const result = await adapter.publish({
      ...article,
      cover: 'https://example.com/cover.png',
      summary,
    })

    expect(result).toMatchObject({ success: true, draftOnly: true, postId: 'draft-1' })
    expect(upload).toHaveBeenCalledWith('https://example.com/cover.png')
    expect(draftBody(port.fetch)).toMatchObject({
      cover_image: 'https://imagex.example.com/cover.png',
      brief_content: summary.replace(/\s+/g, ' ').trim().slice(0, 100),
    })
  })

  it('没有封面和摘要时保留空字段且不上传图片', async () => {
    const upload = vi.spyOn(adapter as any, 'uploadImageByUrl')

    const result = await adapter.publish(article)

    expect(result.success).toBe(true)
    expect(upload).not.toHaveBeenCalled()
    expect(draftBody(port.fetch)).toMatchObject({ cover_image: '', brief_content: '' })
  })

  it('封面上传失败仍创建草稿并清空封面字段', async () => {
    vi.spyOn(adapter as any, 'uploadImageByUrl').mockRejectedValue(new Error('upload failed'))

    const result = await adapter.publish({
      ...article,
      cover: 'https://example.com/cover.png',
      summary: '摘要',
    })

    expect(result.success).toBe(true)
    expect(draftBody(port.fetch)).toMatchObject({ cover_image: '', brief_content: '摘要' })
    expect(port.headerRules.remove).toHaveBeenCalledTimes(2)
  })
})
