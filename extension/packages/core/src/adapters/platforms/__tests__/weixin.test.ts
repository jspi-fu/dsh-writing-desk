import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WeixinAdapter } from '../weixin'
import type { RuntimeInterface } from '../../../runtime/interface'
import type { Article, HeaderRule } from '../../../types'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const baseArticle: Article = {
  title: '测试标题',
  markdown: '# 标题\n\n正文',
  html: '<section><p>正文</p></section>',
}

const LOGIN_HOME_HTML = `<!doctype html><html><body><script>
    var wx = { commonData: { data: { t: "TOKEN123", nick_name: "测试号", ticket: "TICKET123", user_name: "gh_test", time: "1700000000" } } };
  </script></body></html>`

/**
 * 假 runtime:按 URL 分支返回公众号各接口的响应,并记录 operate_appmsg 的表单体。
 * checkAuth 的首页 HTML 带 token/ticket/user_name 等,让适配器免登录态直通。
 */
function createRuntime() {
  const homeHtml = LOGIN_HOME_HTML
  const uploadResponse = vi.fn(() => json({ base_resp: { err_msg: 'ok', ret: 0 }, cdn_url: 'https://mmbiz.qpic.cn/cdn-uploaded', content: '42' }))
  const cropResponse = vi.fn(() => json({
    base_resp: { err_msg: 'ok', ret: 0 },
    result: [
      { cdnurl: 'https://mmbiz.qpic.cn/crop-235', file_id: 11 },
      { cdnurl: 'https://mmbiz.qpic.cn/crop-11', file_id: 12 },
    ],
  }))
  const calls: { url: string; body?: string }[] = []
  const fetch = vi.fn(async (url: string, options?: RequestInit): Promise<Response> => {
    const target = String(url)
    // URLSearchParams 直接 String 化;FormData 用构造器逐项转(URLSearchParams 能吃 entries 形状)
    calls.push({ url: target, body: serializeBody(options?.body) })
    if (target === 'https://mp.weixin.qq.com/') return new Response(homeHtml)
    if (target.includes('filetransfer')) return uploadResponse()
    if (target.includes('cropimage')) return cropResponse()
    if (target.includes('operate_appmsg')) {
      return json({ appMsgId: 'MSG001', ret: 0, base_resp: { ret: 0, err_msg: 'ok' } })
    }
    throw new Error('Unexpected test request: ' + target)
  })
  const headerRules = {
    add: vi.fn(async (_rule: HeaderRule) => 'rule-test'),
    remove: vi.fn(async (_id: string) => {}),
    clear: vi.fn(async () => {}),
  }
  const runtime = { type: 'extension', fetch, headerRules } as unknown as RuntimeInterface
  return { runtime, fetch, headerRules, calls, uploadResponse, cropResponse }
}

const squareCover = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC'
const tallCover = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAIAAAAW4yFwAAAAC0lEQVR4nGNggAAAAAgAAbdYc5UAAAAASUVORK5CYII='
const fetchData = globalThis.fetch

/** 请求体统一转成 k=v 串:URLSearchParams 原生,FormData 逐项展开。 */
function serializeBody(body: unknown): string | undefined {
  if (body == null) return undefined
  if (typeof body === 'string') return body
  if (typeof (body as URLSearchParams).forEach === 'function') {
    const parts: string[] = []
    ;(body as URLSearchParams).forEach((value, key) => {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    })
    return parts.join('&')
  }
  return undefined
}

/** 从表单体里取某个字段值:URLSearchParams 按 k=v 解析,FormData 直接 get。 */
function field(body: string | FormData | undefined, key: string): string {
  if (body instanceof FormData) {
    const value = body.get(key)
    return typeof value === 'string' ? value : ''
  }
  return new URLSearchParams(body ?? '').get(key) ?? ''
}

describe('WeixinAdapter 封面与摘要', () => {
  let adapter: WeixinAdapter
  let port: ReturnType<typeof createRuntime>
  const closeBitmap = vi.fn()
  beforeEach(async () => {
    closeBitmap.mockClear()
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (!url.startsWith('data:')) throw new Error('Unexpected test download: ' + url)
      return fetchData(url)
    }))
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      const uri = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`
      if (uri === squareCover) return { width: 1, height: 1, close: closeBitmap }
      if (uri === tallCover) return { width: 1, height: 2, close: closeBitmap }
      throw new DOMException('Invalid image bytes', 'InvalidStateError')
    })
    adapter = new WeixinAdapter()
    port = createRuntime()
    await adapter.init(port.runtime)
  })

  afterEach(() => { vi.unstubAllGlobals() })

  it('checkAuth 从首页提取登录态', async () => {
    const auth = await adapter.checkAuth()
    expect(auth.isAuthenticated).toBe(true)
  })

  it('没有窗口 Image 时仍上传封面、裁剪头图和卡片、回填摘要', async () => {
    expect(typeof globalThis.Image).toBe('undefined')
    const article: Article & { digest?: string } = {
      ...baseArticle,
      cover: squareCover,
      digest: '这是我认真写的摘要',
    }
    const result = await adapter.publish(article)
    expect(result.success).toBe(true)
    expect(result.message).toBeUndefined()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)

    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(create).toBeTruthy()
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    // 一次裁剪请求带两个比例(公众号图文只有 2.35:1 与 1:1)
    expect(field(crop?.body, 'size_count')).toBe('2')
    // 封面两个真实比例与默认位都回填
    expect(field(create?.body, 'cdn_url0')).toBe('https://mmbiz.qpic.cn/crop-235')
    expect(field(create?.body, 'cdn_1_1_url0')).toBe('https://mmbiz.qpic.cn/crop-11')
    expect(field(create?.body, 'cdn_235_1_url0')).toBe('https://mmbiz.qpic.cn/crop-235')
    expect(field(create?.body, 'cdn_url_back0')).toBe('https://mmbiz.qpic.cn/crop-11')
    // crop_list0 带 2_35_1/1_1 两个裁剪比
    const cropList = JSON.parse(field(create?.body, 'crop_list0') || '{}')
    expect(cropList.crop_list?.map((row: { ratio: string }) => row.ratio)).toEqual(['2_35_1', '1_1'])
    // 摘要:digest0=摘要,auto_gen_digest0=0
    expect(field(create?.body, 'digest0')).toBe('这是我认真写的摘要')
    expect(field(create?.body, 'auto_gen_digest0')).toBe('0')
    // 封面上传先于裁剪,裁剪先于建文
    const uploadIdx = port.calls.findIndex(call => call.url.includes('filetransfer'))
    const cropIdx = port.calls.findIndex(call => call.url.includes('cropimage'))
    const createIdx = port.calls.findIndex(call => call.url.includes('operate_appmsg'))
    expect(uploadIdx).toBeGreaterThanOrEqual(0)
    expect(uploadIdx).toBeLessThan(cropIdx)
    expect(cropIdx).toBeLessThan(createIdx)
    expect(closeBitmap).toHaveBeenCalledTimes(1)
  })

  it('有摘要超 120 字:digest0 截到 120 字', async () => {
    const longDigest = '长'.repeat(300)
    const article: Article & { digest?: string } = { ...baseArticle, digest: longDigest }
    await adapter.publish(article)
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'digest0')).toBe('长'.repeat(120))
    expect(field(create?.body, 'auto_gen_digest0')).toBe('0')
  })

  it('无封面无摘要:不请求 cropimage,digest0 空、auto_gen_digest0=1', async () => {
    const result = await adapter.publish({ ...baseArticle })
    expect(result).toMatchObject({ success: true, postId: 'MSG001' })
    expect(result.message).toBeUndefined()
    expect(port.calls.some(call => call.url.includes('cropimage'))).toBe(false)
    expect(port.calls.some(call => call.url.includes('filetransfer'))).toBe(false)
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'digest0')).toBe('')
    expect(field(create?.body, 'auto_gen_digest0')).toBe('1')
    expect(field(create?.body, 'cdn_url0')).toBe('')
  })

  it('封面只裁公众号图文的两个真实比例:2.35:1 头图与 1:1 转发卡片,不再有 16:9/3:4', async () => {
    const article: Article = { ...baseArticle, cover: squareCover }
    await adapter.publish(article)
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    expect(field(crop?.body, 'size_count')).toBe('2')
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    // 方形图整图取景:2.35 满宽、高 1/2.35,纵向居中
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size0_x2'))).toBeCloseTo(1, 6)
    expect(Number(field(crop?.body, 'size0_y2')) - Number(field(crop?.body, 'size0_y1'))).toBeCloseTo(1 / 2.35, 6)
    // 1:1 满整图
    expect(Number(field(crop?.body, 'size1_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(1, 6)
    // 表单回填两个真实位,16:9 / 3:4 不再出现
    expect(field(create?.body, 'cdn_url0')).toBe('https://mmbiz.qpic.cn/crop-235')
    expect(field(create?.body, 'cdn_235_1_url0')).toBe('https://mmbiz.qpic.cn/crop-235')
    expect(field(create?.body, 'cdn_1_1_url0')).toBe('https://mmbiz.qpic.cn/crop-11')
    expect(Object.keys(Object.fromEntries(new URLSearchParams(create?.body ?? '')))).not.toContain('cdn_16_9_url0')
    expect(Object.keys(Object.fromEntries(new URLSearchParams(create?.body ?? '')))).not.toContain('cdn_3_4_url0')
    // crop_list0 记的是真实用到的两个矩形
    const cropList = JSON.parse(field(create?.body, 'crop_list0') || '{}')
    expect(cropList.crop_list?.map((row: { ratio: string }) => row.ratio)).toEqual(['2_35_1', '1_1'])
    expect(Number(cropList.crop_list[0].x2) - Number(cropList.crop_list[0].x1)).toBeCloseTo(1, 6)
  })

  it('每种比例各用自己那块取景框:head 进 size0、card 进 size1', async () => {
    const article: Article = {
      ...baseArticle,
      cover: squareCover,
      coverCrops: {
        head: { x1: 0.1, y1: 0.2, x2: 0.9, y2: 0.6 },
        card: { x1: 0.25, y1: 0.25, x2: 0.75, y2: 0.75 },
      },
    }
    await adapter.publish(article)
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    // 2.35:1 头图直接用 head 那块
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0.1, 6)
    expect(Number(field(crop?.body, 'size0_y1'))).toBeCloseTo(0.2, 6)
    expect(Number(field(crop?.body, 'size0_x2'))).toBeCloseTo(0.9, 6)
    expect(Number(field(crop?.body, 'size0_y2'))).toBeCloseTo(0.6, 6)
    // 1:1 转发卡片直接用 card 那块
    expect(Number(field(crop?.body, 'size1_x1'))).toBeCloseTo(0.25, 6)
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0.25, 6)
    expect(Number(field(crop?.body, 'size1_x2'))).toBeCloseTo(0.75, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(0.75, 6)
    // crop_list0 记的是同一对矩形
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    const cropList = JSON.parse(field(create?.body, 'crop_list0') || '{}')
    expect(cropList.crop_list?.[0]).toMatchObject({ ratio: '2_35_1', x1: 0.1, y1: 0.2, x2: 0.9, y2: 0.6 })
    expect(cropList.crop_list?.[1]).toMatchObject({ ratio: '1_1', x1: 0.25, y1: 0.25, x2: 0.75, y2: 0.75 })
  })

  it('取景框只给一块时,另一块比例走整图居中兜底', async () => {
    const article: Article = {
      ...baseArticle,
      cover: tallCover,
      coverCrops: { head: { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.5 } },
    }
    await adapter.publish(article)
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0.1, 6)
    expect(Number(field(crop?.body, 'size0_y2'))).toBeCloseTo(0.5, 6)
    // card 兜底:宽 1、高 900/1800 = 0.5,纵向居中 y1 = 0.25
    expect(Number(field(crop?.body, 'size1_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size1_x2'))).toBeCloseTo(1, 6)
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0.25, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(0.75, 6)
  })

  it('取景框非法(边过小/非有限数值)时该比例走整图居中兜底', async () => {
    await adapter.publish({
      ...baseArticle,
      cover: tallCover,
      coverCrops: {
        head: { x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.51 }, // 两边都不到 0.02
        card: { x1: Number.NaN, y1: 0, x2: 1, y2: 1 },
      },
    })
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    // head 兜底:宽满 1、高 = (1 * 0.5) / 2.35
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size0_x2'))).toBeCloseTo(1, 6)
    expect(Number(field(crop?.body, 'size0_y2')) - Number(field(crop?.body, 'size0_y1'))).toBeCloseTo(0.5 / 2.35, 6)
    // card 兜底:同超高图的 1:1 居中框
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0.25, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(0.75, 6)
  })

  it('取景框两端顺序颠倒或越界时按排序后夹到 0~1', async () => {
    await adapter.publish({
      ...baseArticle,
      cover: squareCover,
      coverCrops: {
        head: { x1: 0.9, y1: 0.8, x2: 0.1, y2: 0.2 },
        card: { x1: -0.5, y1: -0.5, x2: 1.5, y2: 1.5 },
      },
    })
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0.1, 6)
    expect(Number(field(crop?.body, 'size0_y1'))).toBeCloseTo(0.2, 6)
    expect(Number(field(crop?.body, 'size0_x2'))).toBeCloseTo(0.9, 6)
    expect(Number(field(crop?.body, 'size0_y2'))).toBeCloseTo(0.8, 6)
    expect(Number(field(crop?.body, 'size1_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size1_x2'))).toBeCloseTo(1, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(1, 6)
  })

  it.each(['坏图', '上传失败', '裁剪失败', '裁剪缺少卡片'])('%s: 返回补封面提示并保留正文草稿', async failure => {
    if (failure === '上传失败') port.uploadResponse.mockReturnValueOnce(json({ base_resp: { ret: -1 } }))
    if (failure === '裁剪失败') port.cropResponse.mockReturnValueOnce(json({ base_resp: { ret: -1 } }))
    if (failure === '裁剪缺少卡片') port.cropResponse.mockReturnValueOnce(json({
      base_resp: { err_msg: 'ok' }, result: [{ cdnurl: 'https://mmbiz.qpic.cn/crop-235' }],
    }))
    const cover = failure === '坏图' ? 'data:image/png;base64,bm90IGEgcG5n' : squareCover
    const result = await adapter.publish({ ...baseArticle, cover })
    expect(result).toMatchObject({ success: true, draftOnly: true, postId: 'MSG001' })
    expect(result.postUrl).toContain('appmsgid=MSG001')
    expect(result.message).toContain('封面未添加')
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'content0')).toContain('正文')
    expect(field(create?.body, 'cdn_url0')).toBe('')
    expect(field(create?.body, 'crop_list0')).toBe('')
    if (failure === '坏图') expect(port.uploadResponse).not.toHaveBeenCalled()
  })

  it('正文图片走临时素材上传并回写 cdn 地址', async () => {
    const article: Article & { html?: string } = {
      ...baseArticle,
      html: '<p>前言</p><img src="data:image/png;base64,AAA"><p>后记</p>',
    }
    await adapter.publish(article)
    const upload = port.calls.find(call => call.url.includes('filetransfer'))
    expect(upload).toBeTruthy()
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'content0')).toContain('https://mmbiz.qpic.cn/cdn-uploaded')
  })

  it('正文图片上传失败仍返回已保存的草稿链接和可选封面提醒', async () => {
    port.uploadResponse.mockImplementation(() => json({ base_resp: { ret: -1 } }))
    const result = await adapter.publish({ ...baseArticle, html: `<p>正文</p><img src="${squareCover}">`, cover: squareCover })
    expect(result).toMatchObject({ success: false, postId: 'MSG001', draftOnly: true })
    expect(result.postUrl).toContain('appmsgid=MSG001')
    expect(result.error).toContain('1 张缺图')
    expect(result.error).toContain('打开草稿核对')
    expect(result.error).toContain('封面未添加')
    expect(port.calls.filter(call => call.url.includes('operate_appmsg'))).toHaveLength(1)
  })

  it.each([
    { response: { ret: 40164, errmsg: 'invalid ip 203.0.113.7, not in whitelist rid: fixture-private' }, ip: '203.0.113.7' },
    { response: { errcode: 40164, errmsg: 'invalid ip 192.0.2.3' }, ip: '192.0.2.3' },
    { response: { base_resp: { ret: 40164, err_msg: 'invalid ip 2001:db8::5, rid: fixture-private' } }, ip: '2001:db8::5' },
    { response: { ret: 40164 }, ip: '' },
    { response: { ret: 40164, errmsg: 'invalid ip 999.2.3.4 or 1.2.3.4.example, rid: fixture-private' }, ip: '' },
  ])('40164 仅用微信响应里的有效地址生成白名单指引 ($ip)', async ({ response, ip }) => {
    port.fetch.mockResolvedValueOnce(new Response(LOGIN_HOME_HTML)).mockResolvedValueOnce(json(response))
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const result = await adapter.publish(baseArticle)
      expect(result.success).toBe(false)
      expect(result.error).toContain('IP 白名单')
      expect(result.error).toContain(ip || '当前 IP')
      expect(result.error).not.toMatch(/fixture-private|999\.2\.3\.4|1\.2\.3\.4/)
      expect(JSON.stringify(output.mock.calls)).not.toContain('fixture-private')
      expect(port.fetch).toHaveBeenCalledTimes(2)
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      output.mockRestore()
    }
  })
})
