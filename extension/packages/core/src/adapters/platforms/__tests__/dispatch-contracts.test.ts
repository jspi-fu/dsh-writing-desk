import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DoubanAdapter } from '../douban'
import { WoshipmAdapter } from '../woshipm'
import { JuejinAdapter } from '../juejin'
import { SohuAdapter } from '../sohu'
import type { RuntimeInterface } from '../../../runtime/interface'

const article = { title: '离线草稿', markdown: '正文', html: '<p>正文</p>' }
const json = (body: unknown) => new Response(JSON.stringify(body))

function runtime(overrides: Partial<RuntimeInterface>): RuntimeInterface {
  return { type: 'extension', ...overrides } as RuntimeInterface
}

function gate() {
  let open!: () => void
  const wait = new Promise<void>(resolve => { open = resolve })
  return { wait, open }
}

function rules() {
  const active = new Set<string>()
  let next = 0
  const add = vi.fn(async () => {
    const id = String(++next)
    active.add(id)
    return id
  })
  const remove = vi.fn(async (id: string) => { active.delete(id) })
  return { active, add, remove, clear: vi.fn() }
}

describe('临时请求头规则', () => {
  it('同一实例并发时，先结束的调用只释放自己的规则', async () => {
    const headerRules = rules()
    const started = [gate(), gate()]
    const finish = [gate(), gate()]
    let index = 0
    const fetch = async () => {
      const i = index++
      started[i].open()
      await finish[i].wait
      return json({ post_id: i + 1 })
    }
    const adapter = new WoshipmAdapter()
    await adapter.init(runtime({ headerRules, fetch }))
    const first = adapter.publish(article)
    await started[0].wait
    const firstIds = new Set(headerRules.active)
    const second = adapter.publish(article)
    await started[1].wait
    const secondIds = new Set([...headerRules.active].filter(id => !firstIds.has(id)))
    expect(firstIds.size).toBeGreaterThan(0)
    expect(secondIds.size).toBe(firstIds.size)
    finish[0].open()
    try {
      expect((await first).success).toBe(true)
      expect(headerRules.active).toEqual(secondIds)
    } finally {
      finish[1].open()
      expect((await second).success).toBe(true)
    }
    expect(headerRules.active.size).toBe(0)
    expect(headerRules.remove).toHaveBeenCalledTimes(firstIds.size + secondIds.size)
  })

  it('注册到一半失败时撤销已有规则，不执行投递', async () => {
    const headerRules = rules()
    headerRules.add.mockImplementationOnce(async () => {
      headerRules.active.add('partial')
      return 'partial'
    }).mockRejectedValueOnce(new Error('规则注册失败'))
    const adapter = new WoshipmAdapter()
    const fetch = vi.fn()
    await adapter.init(runtime({ headerRules, fetch }))
    expect(await adapter.publish(article)).toMatchObject({ success: false, error: '规则注册失败' })
    expect(fetch).not.toHaveBeenCalled()
    expect(headerRules.active.size).toBe(0)
    expect(headerRules.remove.mock.calls).toEqual([['partial']])
  })

  it.each([true, false])('正常或任务失败都释放已注册规则 (success=%s)', async (success) => {
    const headerRules = rules()
    const fetch = async () => {
      if (!success) throw new Error('离线失败')
      return json({ post_id: 42 })
    }
    const adapter = new WoshipmAdapter()
    await adapter.init(runtime({ headerRules, fetch }))
    expect((await adapter.publish(article)).success).toBe(success)
    expect(headerRules.add.mock.calls.length).toBeGreaterThan(0)
    expect(headerRules.remove.mock.calls.length).toBe(headerRules.add.mock.calls.length)
    expect(headerRules.active.size).toBe(0)
    expect(headerRules.clear).not.toHaveBeenCalled()
  })
})

describe('图片转存回执', () => {
  const source = 'https://source.invalid/cover.png'
  const embedded = 'data:image/png;base64,AA=='
  const hosted = 'https://image.woshipm.com/cover.png'
  const readImage = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url !== embedded && !url.startsWith('https://source.invalid/')) throw new Error('非预期的来源图片')
    return new Response('fixture image')
  })
  beforeEach(() => { readImage.mockClear(); vi.stubGlobal('fetch', readImage) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['原地址', '等价原地址', '上传异常', 'HTTP 失败'])('重复图片遇到%s后仍可转存，只缓存新地址', async (first) => {
    const upload = vi.fn(async () => json({ data: [{ url: hosted }] }))
    upload.mockImplementationOnce(async () => {
      if (first === '上传异常') throw new Error('离线转存失败')
      if (first === 'HTTP 失败') return new Response(JSON.stringify({ data: [{ url: hosted }] }), { status: 503 })
      return json({ data: [{ url: first === '原地址' ? source : source.replace('source.invalid', 'SOURCE.invalid:443') }] })
    })
    let saved = ''
    const adapter = new WoshipmAdapter()
    await adapter.init(runtime({ fetch: async (url, options) => {
      if (url.endsWith('/upload')) return upload()
      saved = (options?.body as URLSearchParams).get('post_content') ?? ''
      return json({ post_id: 42 })
    } }))
    const tag = `<img src="${source}" />`
    const result = await adapter.publish({ ...article, html: tag.repeat(3) })
    expect(readImage).toHaveBeenCalledWith(source, expect.objectContaining({ credentials: 'omit' }))
    expect(upload).toHaveBeenCalledTimes(2)
    expect(saved.split(hosted)).toHaveLength(4)
    expect(saved).not.toContain(source)
    expect(result).toMatchObject({ success: true, postId: '42' })
    expect(result.error).toBeUndefined()
  })

  it('后续图片的原地址等于前一张的新地址时，替换不串位', async () => {
    const next = 'https://source.invalid/same.png'
    const uploads = [next, hosted]
    let saved = ''
    const adapter = new WoshipmAdapter()
    await adapter.init(runtime({ fetch: async (url, options) => {
      if (url.endsWith('/upload')) return json({ data: [{ url: uploads.shift() }] })
      saved = (options?.body as URLSearchParams).get('post_content') ?? ''
      return json({ post_id: 42 })
    } }))
    const img = (url: string) => `<img src="${url}" />`
    expect((await adapter.publish({ ...article, html: img(source) + img(next) })).success).toBe(true)
    expect(saved).toBe(img(next) + img(hosted))
  })

  it.each([['掘金', JuejinAdapter], ['人人产品经理', WoshipmAdapter]] as const)('%s 区分保留的外链与未转存的内嵌图，仍可打开草稿', async (_name, Adapter) => {
    const adapter = new Adapter()
    const drafts: string[] = []
    await adapter.init(runtime({ fetch: async (url, options) => {
      if (options?.method === 'HEAD') return new Response(null, { headers: { 'x-ware-csrf-token': '0,fixture' } })
      if (url.includes('/article_draft/create')) {
        drafts.push(JSON.parse(String(options?.body)).mark_content)
        return json({ data: { id: '42' } })
      }
      if (url.endsWith('admin-ajax.php')) {
        drafts.push((options?.body as URLSearchParams).get('post_content') ?? '')
        return json({ post_id: 42 })
      }
      return new Response(null, { status: 503 })
    } }))
    const markdown = `![原图](${source}) ![内嵌图](${embedded})`
    const html = `<img src="${source}" alt="原图" /><img src="${embedded}" alt="内嵌图" />`
    const result = await adapter.publish({ ...article, markdown, html })
    for (const src of [source, embedded]) {
      expect(readImage).toHaveBeenCalledWith(src, expect.objectContaining({ credentials: 'omit' }))
    }
    expect(drafts).toEqual([adapter.meta.id === 'juejin' ? markdown : html])
    expect(result).toMatchObject({ success: false, draftOnly: true, postId: '42', postUrl: expect.stringContaining('42') })
    expect(result.error).toMatch(/1 张保留原链/)
    expect(result.error).toMatch(/1 张缺图/)
    expect(result.error).not.toContain(embedded)
  })

  it.each(['读取失败', '上传失败'])('搜狐图片%s时仍保留可打开的草稿，并明确图片未完整转存', async mode => {
    const fixture = sohuFixture(async () => 'fixture')
    const upload = vi.fn(async () => new Response(null, { status: 503 }))
    const adapter = new SohuAdapter()
    await adapter.init(runtime({ ...fixture.runtime, fetch: async (url, options) => {
      if (url.includes('/outerUpload/')) return upload()
      return fixture.fetch(url, options)
    } }))
    if (mode === '读取失败') readImage.mockRejectedValueOnce(new Error('offline'))
    const html = `<img src="${mode === '读取失败' ? embedded : source}" alt="封面" />`
    const result = await adapter.publish({ ...article, html })
    expect(fixture.saves).toHaveLength(1)
    expect(JSON.parse(String(fixture.saves[0].body)).content).toBe(html)
    expect(result).toMatchObject({
      success: false,
      draftOnly: true,
      postId: '42',
      postUrl: 'https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle?spm=smmp.articlelist.0.0&contentStatus=2&id=42',
    })
    expect(result.error).toMatch(/草稿已保存，但图片未全部转存/)
    expect(result.error).toMatch(mode === '读取失败' ? /1 张缺图/ : /1 张保留原链/)
  })
})

function sohuFixture(getCookie?: RuntimeInterface['getCookie']) {
  const saves: RequestInit[] = []
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes('/account/list')) return json({ code: 2000000, data: { data: [{ accounts: [{ id: '7', nickName: '作者', avatar: '' }] }] } })
    if (url.includes('/draft/v2') && options?.method === 'POST') {
      saves.push(options)
      return json({ success: true, data: 42 })
    }
    throw new Error('非预期的请求')
  })
  return { fetch, saves, runtime: runtime({ fetch, getCookie }) }
}

describe('搜狐就绪状态', () => {
  const marker = 'synthetic-sensitive-fixture'

  it('只使用已读取的会话状态，不生成设备头或记录会话值', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const getCookie = vi.fn(async (domain: string, name: string) => domain === '.sohu.com' && name === 'mp-cv' ? marker : null)
      const fixture = sohuFixture(getCookie)
      const adapter = new SohuAdapter()
      await adapter.init(fixture.runtime)
      const result = await adapter.publish(article)
      expect(result).toMatchObject({ success: true, draftOnly: true, postId: '42' })
      const headers = new Headers(fixture.saves[0].headers)
      expect(headers.get('sp-cm')).toBe(marker)
      expect(headers.has('dv-id')).toBe(false)
      expect(JSON.stringify(logs.mock.calls)).not.toContain(marker)
      expect(JSON.stringify(result)).not.toContain(marker)
    } finally {
      logs.mockRestore()
    }
  })

  it.each(['缺失', '异常', '无读取能力'])('%s 时拒绝投递，区分缺失与异常并提示刷新或登录', async (mode) => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
    const getCookie = mode === '无读取能力' ? undefined : async () => {
      if (mode === '异常') throw new Error(marker)
      return null
    }
    try {
      const fixture = sohuFixture(getCookie)
      const adapter = new SohuAdapter()
      await adapter.init(fixture.runtime)
      const auth = await adapter.checkAuth()
      const result = await adapter.publish(article)
      expect(auth.isAuthenticated).toBe(false)
      expect(result.success).toBe(false)
      expect(result.error).toMatch(mode === '缺失' ? /缺失/ : /读取/)
      expect(result.error).toMatch(/刷新|登录/)
      expect(fixture.saves).toHaveLength(0)
      expect(JSON.stringify([auth, result, logs.mock.calls])).not.toContain(marker)
    } finally {
      logs.mockRestore()
    }
  })

  it.each(['服务端回显', '网络异常'])('草稿保存失败时不在回执或日志透出%s的会话值', async (mode) => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const fixture = sohuFixture(async () => marker)
      const adapter = new SohuAdapter()
      await adapter.init(runtime({ ...fixture.runtime, fetch: async (url, options) => {
        if (url.includes('/draft/v2')) {
          if (mode === '网络异常') throw new Error(marker)
          return json({ success: false, msg: marker })
        }
        return fixture.fetch(url, options)
      } }))
      const result = await adapter.publish(article)
      expect(result).toMatchObject({ success: false, error: expect.stringMatching(/草稿/) })
      expect(JSON.stringify([result, logs.mock.calls])).not.toContain(marker)
    } finally {
      logs.mockRestore()
    }
  })

  it('先前的就绪状态不能代替当前会话，不使用旧值投递', async () => {
    const getCookie = vi.fn(async (): Promise<string | null> => null).mockResolvedValueOnce(marker)
    const fixture = sohuFixture(getCookie)
    const adapter = new SohuAdapter()
    await adapter.init(fixture.runtime)
    expect((await adapter.checkAuth()).isAuthenticated).toBe(true)
    expect((await adapter.publish(article)).success).toBe(false)
    expect(fixture.saves).toHaveLength(0)
  })
})

describe('草稿投递', () => {
  it.each([true, undefined, false])('豆瓣没有可靠草稿入口时不建帖 (draftOnly=%s)', async (draftOnly) => {
    const fetch = vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'POST'
      ? json({ id: 'private-topic' })
      : new Response('user: {"id":"123","name":"离线用户"}'))
    const adapter = new DoubanAdapter()
    await adapter.init(runtime({ fetch, getCookie: async () => 'fixture' }))
    const result = await adapter.publish(article, { draftOnly })
    expect(fetch.mock.calls).toHaveLength(0)
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/不支持.*草稿/) })
    expect(result.postUrl).toBeUndefined()
    expect(result.draftOnly).toBeUndefined()
    expect(adapter.meta.capabilities).not.toContain('draft')
  })

  it('支持的平台只保存草稿，回执指向该草稿', async () => {
    const fetch = vi.fn(async (_url: string, options?: RequestInit) => {
      expect(options?.method).toBe('POST')
      expect((options?.body as URLSearchParams).get('action')).toBe('add_draft')
      return json({ post_id: 42 })
    })
    const adapter = new WoshipmAdapter()
    await adapter.init(runtime({ fetch }))
    expect(await adapter.publish(article, { draftOnly: true })).toMatchObject({
      success: true, draftOnly: true, postId: '42', postUrl: 'https://www.woshipm.com/writing?pid=42',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
