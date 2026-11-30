import { describe, it, expect, vi, beforeEach } from 'vitest'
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
  const calls: { url: string; body?: string }[] = []
  const fetch = vi.fn(async (url: string, options?: RequestInit): Promise<Response> => {
    const target = String(url)
    // URLSearchParams 直接 String 化;FormData 用构造器逐项转(URLSearchParams 能吃 entries 形状)
    calls.push({ url: target, body: serializeBody(options?.body) })
    if (target === 'https://mp.weixin.qq.com/') return new Response(homeHtml)
    if (target.includes('filetransfer')) {
      return json({ base_resp: { err_msg: 'ok', ret: 0 }, cdn_url: 'https://mmbiz.qpic.cn/cdn-uploaded', content: '42' })
    }
    if (target.includes('cropimage')) {
      return json({
        base_resp: { err_msg: 'ok', ret: 0 },
        result: [
          { cdnurl: 'https://mmbiz.qpic.cn/crop-169', file_id: 11 },
          { cdnurl: 'https://mmbiz.qpic.cn/crop-11', file_id: 12 },
          { cdnurl: 'https://mmbiz.qpic.cn/crop-34', file_id: 13 },
        ],
      })
    }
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
  return { runtime, fetch, headerRules, calls }
}

/** 在 jsdom 环境里预置 Image 解码:所有图都按 900x900 报尺寸(16:9/1:1/3:4 都要走居中裁剪)。 */
function stubImageSize(width: number, height: number) {
  const OriginalImage = globalThis.Image
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = width
    naturalHeight = height
    set src(_value: string) {
      queueMicrotask(() => this.onload?.())
    }
  }
  // @ts-expect-error 测试替身
  globalThis.Image = FakeImage
  return () => {
    globalThis.Image = OriginalImage
  }
}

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
  beforeEach(async () => {
    adapter = new WeixinAdapter()
    port = createRuntime()
    await adapter.init(port.runtime)
  })

  it('checkAuth 从首页提取登录态', async () => {
    const auth = await adapter.checkAuth()
    expect(auth.isAuthenticated).toBe(true)
  })

  it('有封面有摘要:上传封面→三比例裁剪→回填 cdn_url0 系列与 crop_list0;digest0 用摘要并关自动生成', async () => {
    stubImageSize(900, 900)
    const article: Article & { digest?: string } = {
      ...baseArticle,
      cover: 'data:image/png;base64,AAA',
      digest: '这是我认真写的摘要',
    }
    const result = await adapter.publish(article)
    expect(result.success).toBe(true)

    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(create).toBeTruthy()
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    // 一次裁剪请求带两个比例(公众号图文只有 2.35:1 与 1:1)
    expect(field(crop?.body, 'size_count')).toBe('2')
    // 封面两个真实比例与默认位都回填
    expect(field(create?.body, 'cdn_url0')).toBe('https://mmbiz.qpic.cn/crop-169')
    expect(field(create?.body, 'cdn_1_1_url0')).toBe('https://mmbiz.qpic.cn/crop-11')
    expect(field(create?.body, 'cdn_235_1_url0')).toBe('https://mmbiz.qpic.cn/crop-169')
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
  })

  it('有摘要超 120 字:digest0 截到 120 字', async () => {
    stubImageSize(900, 900)
    const longDigest = '长'.repeat(300)
    const article: Article & { digest?: string } = { ...baseArticle, digest: longDigest }
    await adapter.publish(article)
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'digest0')).toBe('长'.repeat(120))
    expect(field(create?.body, 'auto_gen_digest0')).toBe('0')
  })

  it('无封面无摘要:不请求 cropimage,digest0 空、auto_gen_digest0=1', async () => {
    await adapter.publish({ ...baseArticle })
    expect(port.calls.some(call => call.url.includes('cropimage'))).toBe(false)
    expect(port.calls.some(call => call.url.includes('filetransfer'))).toBe(false)
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'digest0')).toBe('')
    expect(field(create?.body, 'auto_gen_digest0')).toBe('1')
    expect(field(create?.body, 'cdn_url0')).toBe('')
  })

  it('封面只裁公众号图文的两个真实比例:2.35:1 头图与 1:1 转发卡片,不再有 16:9/3:4', async () => {
    stubImageSize(900, 900)
    const article: Article = { ...baseArticle, cover: 'data:image/png;base64,AAA' }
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
    expect(field(create?.body, 'cdn_url0')).toBe('https://mmbiz.qpic.cn/crop-169')
    expect(field(create?.body, 'cdn_235_1_url0')).toBe('https://mmbiz.qpic.cn/crop-169')
    expect(field(create?.body, 'cdn_1_1_url0')).toBe('https://mmbiz.qpic.cn/crop-11')
    expect(Object.keys(Object.fromEntries(new URLSearchParams(create?.body ?? '')))).not.toContain('cdn_16_9_url0')
    expect(Object.keys(Object.fromEntries(new URLSearchParams(create?.body ?? '')))).not.toContain('cdn_3_4_url0')
    // crop_list0 记的是真实用到的两个矩形
    const cropList = JSON.parse(field(create?.body, 'crop_list0') || '{}')
    expect(cropList.crop_list?.map((row: { ratio: string }) => row.ratio)).toEqual(['2_35_1', '1_1'])
    expect(Number(cropList.crop_list[0].x2) - Number(cropList.crop_list[0].x1)).toBeCloseTo(1, 6)
  })

  it('封面框选决定取景:左上四分之一框选时两种比例的窗口都落在框内', async () => {
    stubImageSize(1200, 1200) // 方形图,框选左上 1/4
    const article: Article = {
      ...baseArticle,
      cover: 'data:image/png;base64,AAA',
      coverCrop: { x1: 0, y1: 0, x2: 0.5, y2: 0.5 },
    }
    await adapter.publish(article)
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    expect(crop).toBeTruthy()
    // 2.35 窗口宽度受限:满框宽 0.5,高 = 0.5/2.35
    expect(Number(field(crop?.body, 'size0_x1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size0_x2'))).toBeCloseTo(0.5, 6)
    // 1:1 窗口 = 框本身
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0, 6)
    expect(Number(field(crop?.body, 'size1_y2'))).toBeCloseTo(0.5, 6)
    // 所有窗口都不越出框选区域
    for (const index of [0, 1]) {
      expect(Number(field(crop?.body, `size${index}_x1`))).toBeGreaterThanOrEqual(0)
      expect(Number(field(crop?.body, `size${index}_x2`))).toBeLessThanOrEqual(0.5 + 1e-9)
      expect(Number(field(crop?.body, `size${index}_y1`))).toBeGreaterThanOrEqual(0)
      expect(Number(field(crop?.body, `size${index}_y2`))).toBeLessThanOrEqual(0.5 + 1e-9)
    }
  })

  it('封面框选缺省或非法时回落整图居中裁', async () => {
    stubImageSize(900, 1800) // 超高图:1:1 高度受限
    await adapter.publish({ ...baseArticle, cover: 'data:image/png;base64,AAA' })
    const crop = port.calls.find(call => call.url.includes('cropimage'))
    // 1:1 窗高 = 900/1800 = 0.5,居中 y1 = 0.25
    expect(Number(field(crop?.body, 'size1_y1'))).toBeCloseTo(0.25, 6)

    port.calls.length = 0
    await adapter.publish({
      ...baseArticle,
      cover: 'data:image/png;base64,AAA',
      coverCrop: { x1: 0.5, y1: 0.5, x2: 0.51, y2: 0.51 }, // 面积过小
    })
    const crop2 = port.calls.find(call => call.url.includes('cropimage'))
    expect(Number(field(crop2?.body, 'size1_y1'))).toBeCloseTo(0.25, 3)
  })

  it('封面上传失败:不阻断投递,正文仍建草稿', async () => {
    stubImageSize(900, 900)
    // 先让封面素材上传失败(命中 filetransfer 的分支前先拦掉 data URI 图)
    port.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
      const target = String(url)
      if (target === 'https://mp.weixin.qq.com/') return new Response(LOGIN_HOME_HTML)
      if (target.includes('operate_appmsg')) return json({ appMsgId: 'MSG001', ret: 0 })
      if (target.includes('filetransfer') || target.includes('cropimage')) {
        return json({ base_resp: { err_msg: 'fail', ret: -1 } })
      }
      throw new Error('Unexpected test request: ' + target)
    })
    const article: Article & { cover?: string } = { ...baseArticle, cover: 'data:image/png;base64,AAA' }
    const result = await adapter.publish(article)
    expect(result.success).toBe(true)
    const create = port.calls.find(call => call.url.includes('operate_appmsg'))
    expect(field(create?.body, 'cdn_url0')).toBe('')
  })

  it('正文图片走临时素材上传并回写 cdn 地址', async () => {
    stubImageSize(900, 900)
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

  it('错误码翻人话:40164 提示 IP 白名单', async () => {
    port.fetch.mockImplementation(async (url: string) => {
      if (String(url) === 'https://mp.weixin.qq.com/') return new Response('<html></html>')
      throw new Error('Unexpected test request: ' + url)
    })
    const result = await adapter.publish(baseArticle)
    // 未登录走 checkAuth 失败路径,不是 ret 码路径;用 formatError 的公开行为验证:
    // 直接构造带 40164 的保存响应
    port.fetch.mockImplementation(async (url: string) => {
      const target = String(url)
      if (target === 'https://mp.weixin.qq.com/') {
        return new Response(`<!doctype html><html><body><script>
          var wx = { commonData: { data: { t: "TOKEN123", nick_name: "测试号", ticket: "TICKET123", user_name: "gh_test", time: "1700000000" } } };
        </script></body></html>`)
      }
      if (target.includes('operate_appmsg')) {
        return json({ ret: 40164, base_resp: { ret: 40164 } })
      }
      throw new Error('Unexpected test request: ' + target)
    })
    const retry = await adapter.publish(baseArticle)
    expect(retry.success).toBe(false)
    expect(String(retry.error)).toContain('IP 白名单')
  })
})
