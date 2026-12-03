/**
 * 微信公众号适配器
 */
import { CodeAdapter, type ImageUploadResult } from '../code-adapter'
import type { Article, AuthResult, SyncResult, PlatformMeta, CoverCrop, CoverCrops } from '../../types'
import type { PublishOptions } from '../types'
import { createLogger } from '../../lib/logger'
import juice from 'juice'
import { z } from 'zod'

const logger = createLogger('Weixin')

interface SaveResponse {
  appMsgId?: string
  ret?: number
  errcode?: number
  errmsg?: string
  base_resp?: { ret?: number; err_msg?: string }
}

const ipAddress = z.string().ip()

function reportedIp(message?: string): string | undefined {
  if (typeof message !== 'string') return undefined
  return message.split(/[\s,;，；、()[\]"'=]+/)
    .map(word => word.replace(/^ipv?[46]?:/i, ''))
    .find(word => ipAddress.safeParse(word).success)
}

interface WeixinMeta {
  token: string
  userName: string
  nickName: string
  ticket: string
  svrTime: number
  avatar: string
}

// 微信公众号的默认 CSS 样式
const WEIXIN_CSS = `
p {
  color: rgb(51, 51, 51);
  font-size: 15px;
  line-height: 1.75em;
  margin: 0 0 1em 0;
}
h1, h2, h3, h4, h5, h6 {
  font-weight: bold;
}
h1 { font-size: 1.25em; line-height: 1.4em; margin: 1em 0 0.5em 0; }
h2 { font-size: 1.125em; margin: 1em 0 0.5em 0; }
h3 { font-size: 1.05em; margin: 0.8em 0 0.4em 0; }
h4, h5, h6 { font-size: 1em; margin: 0.8em 0 0.4em 0; }
li p { margin: 0; }
ul, ol { margin: 1em 0; padding-left: 2em; }
li { margin-bottom: 0.4em; }
pre, tt, code, kbd, samp { font-family: monospace; }
pre { white-space: pre; margin: 1em 0; }
blockquote { border-left: 4px solid #ddd; padding-left: 1em; margin: 1em 0; color: #666; }
hr { border: none; border-top: 1px solid #ddd; margin: 1.5em 0; }
i, cite, em, var, address { font-style: italic; }
b, strong { font-weight: bolder; }
`

/** 取景框校验:四项有限数值、两端排序、夹到 0~1;任一边 < 0.02 视为不合法。 */
function lockCrop(rect?: CoverCrop): CoverCrop | null {
  if (!rect) return null
  const { x1, y1, x2, y2 } = rect
  if (![x1, y1, x2, y2].every(value => Number.isFinite(value))) return null
  const left = Math.min(1, Math.max(0, Math.min(x1, x2)))
  const top = Math.min(1, Math.max(0, Math.min(y1, y2)))
  const right = Math.min(1, Math.max(0, Math.max(x1, x2)))
  const bottom = Math.min(1, Math.max(0, Math.max(y1, y2)))
  if (right - left < 0.02 || bottom - top < 0.02) return null
  return { x1: left, y1: top, x2: right, y2: bottom }
}

export class WeixinAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'weixin',
    name: '微信公众号',
    icon: 'https://mp.weixin.qq.com/favicon.ico',
    homepage: 'https://mp.weixin.qq.com',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  /** 预处理配置: 微信公众号使用 HTML 格式，移除非微信域名链接，压缩标签间空白避免 ProseMirror 产生空节点 */
  readonly preprocessConfig = {
    outputFormat: 'html' as const,
    removeLinks: true,
    keepLinkDomains: ['mp.weixin.qq.com', 'weixin.qq.com'],
    compactHtml: true,
  }

  private weixinMeta: WeixinMeta | null = null

  /** 微信公众号 API 需要的 Header 规则 */
  private readonly HEADER_RULES = [
    {
      urlFilter: '*://mp.weixin.qq.com/cgi-bin/*',
      headers: {
        'Origin': 'https://mp.weixin.qq.com',
        'Referer': 'https://mp.weixin.qq.com/',
      },
      resourceTypes: ['xmlhttprequest'],
    },
  ]

  async checkAuth(): Promise<AuthResult> {
    try {
      const response = await this.runtime.fetch(
        'https://mp.weixin.qq.com/',
        {
          method: 'GET',
          credentials: 'include',
        }
      )

      const html = await response.text()

      const tokenMatch = html.match(/data:\s*\{[\s\S]*?t:\s*["']([^"']+)["']/)
      if (!tokenMatch) {
        logger.debug(' No token found')
        return { isAuthenticated: false }
      }

      const ticketMatch = html.match(/ticket:\s*["']([^"']+)["']/)
      const userNameMatch = html.match(/user_name:\s*["']([^"']+)["']/)
      const nickNameMatch = html.match(/nick_name:\s*["']([^"']+)["']/)
      const timeMatch = html.match(/time:\s*["'](\d+)["']/)
      const headImgMatch = html.match(/head_img:\s*['"]([^'"]+)['"]/)

      const avatarMatch = html.match(/class="weui-desktop-account__thumb"[^>]*src="([^"]+)"/)
      let avatar = avatarMatch ? avatarMatch[1] : (headImgMatch ? headImgMatch[1] : '')
      if (avatar.startsWith('http://')) {
        avatar = avatar.replace('http://', 'https://')
      }

      this.weixinMeta = {
        token: tokenMatch[1],
        userName: userNameMatch ? userNameMatch[1] : '',
        nickName: nickNameMatch ? nickNameMatch[1] : '',
        ticket: ticketMatch ? ticketMatch[1] : '',
        svrTime: timeMatch ? Number(timeMatch[1]) : Date.now() / 1000,
        avatar,
      }

      logger.debug(' Auth info:', {
        userName: this.weixinMeta.userName,
        nickName: this.weixinMeta.nickName,
        hasToken: !!this.weixinMeta.token,
      })

      return {
        isAuthenticated: true,
        userId: this.weixinMeta.userName,
        username: this.weixinMeta.nickName,
        avatar: this.weixinMeta.avatar,
      }
    } catch (error) {
      logger.debug('checkAuth: not logged in -', error)
      return { isAuthenticated: false, error: (error as Error).message }
    }
  }

  async publish(article: Article, options?: PublishOptions): Promise<SyncResult> {
    return this.withHeaderRules(this.HEADER_RULES, async () => {
      logger.info('Starting publish...')

      if (!this.weixinMeta) {
        const auth = await this.checkAuth()
        if (!auth.isAuthenticated) {
          throw new Error('请先登录微信公众号')
        }
      }

      // 微信到微信：使用原始 HTML，跳过所有处理
      const rawHtml = (article as Article & { rawHtml?: string }).rawHtml
      const content = (article.source?.platform === 'weixin' && rawHtml) || article.html || ''
      let images = { content, retained: 0, missing: 0 }

      if (article.source?.platform === 'weixin') {
        logger.info('Source is WeChat, using raw HTML, skipping content processing')
      } else {
        images = await this.processImagesWithReport(
          this.stripExternalLinks(this.processLatex(content)),
          (src) => this.uploadImageByUrl(src),
          {
            skipPatterns: ['mmbiz.qpic.cn', 'mmbiz.qlogo.cn'],
            onProgress: options?.onImageProgress,
          }
        )
        images.content = this.processContent(images.content)
      }

      // 封面与摘要:cover 是 data URI(桥接侧已把资产引用内联)或 http(s) 地址,
      // 上传后按公众号两个真实封面比例(2.35:1 / 1:1)裁剪回填表单;失败只跳过封面。
      let coverFields: Record<string, string> = {}
      let coverWarning: string | undefined
      if (article.source?.platform !== 'weixin' && article.cover) {
        try {
          const cover = await this.uploadCoverWithCrops(article.cover, article.coverCrops)
          coverFields = {
            cdn_url0: cover.cdn235,
            cdn_235_1_url0: cover.cdn235,
            cdn_1_1_url0: cover.cdn11,
            cdn_url_back0: cover.cdn11,
            crop_list0: JSON.stringify({ crop_list: cover.rects }),
          }
        } catch {
          coverWarning = '封面未添加，请在公众号草稿中手动补上封面。'
          logger.warn('Cover upload failed, publishing without cover')
        }
      }

      // 摘要:有 digest 用 digest(公众号上限 120 字)并关掉自动生成;没有保持自动生成
      const digest = (article as { digest?: string }).digest?.trim() ?? ''
      const digestFields = digest
        ? { digest0: digest.slice(0, 120), auto_gen_digest0: '0' }
        : { digest0: '', auto_gen_digest0: '1' }

      const formData = new URLSearchParams({
        token: this.weixinMeta!.token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
        random: String(Math.random()),
        AppMsgId: '',
        count: '1',
        data_seq: '0',
        operate_from: 'Chrome',
        isnew: '0',
        ad_video_transition0: '',
        can_reward0: '0',
        related_video0: '',
        is_video_recommend0: '-1',
        title0: article.title,
        author0: '',
        writerid0: '0',
        fileid0: '',
        ...digestFields,
        content0: images.content,
        sourceurl0: '',
        need_open_comment0: '1',
        only_fans_can_comment0: '0',
        cdn_url0: '',
        cdn_235_1_url0: '',
        cdn_1_1_url0: '',
        cdn_url_back0: '',
        crop_list0: '',
        ...coverFields,
        music_id0: '',
        video_id0: '',
        voteid0: '',
        voteismlt0: '',
        supervoteid0: '',
        cardid0: '',
        cardquantity0: '',
        cardlimit0: '',
        vid_type0: '',
        show_cover_pic0: '0',
        shortvideofileid0: '',
        copyright_type0: '0',
        releasefirst0: '',
        platform0: '',
        reprint_permit_type0: '',
        allow_reprint0: '',
        allow_reprint_modify0: '',
        original_article_type0: '',
        ori_white_list0: '',
        free_content0: '',
        fee0: '0',
        ad_id0: '',
        guide_words0: '',
        is_share_copyright0: '0',
        share_copyright_url0: '',
        source_article_type0: '',
        reprint_recommend_title0: '',
        reprint_recommend_content0: '',
        share_page_type0: '0',
        share_imageinfo0: '{"list":[]}',
        share_video_id0: '',
        dot0: '{}',
        share_voice_id0: '',
        insert_ad_mode0: '',
        categories_list0: '[]',
      })

      const response = await this.runtime.fetch(
        `https://mp.weixin.qq.com/cgi-bin/operate_appmsg?t=ajax-response&sub=create&type=77&token=${this.weixinMeta!.token}&lang=zh_CN`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formData,
        }
      )

      const res = await response.json() as SaveResponse

      if (!res.appMsgId) {
        const errMsg = this.formatError(res)
        throw new Error(errMsg)
      }

      const draftUrl = `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=${res.appMsgId}&token=${this.weixinMeta!.token}&lang=zh_CN`

      const draft = this.savedDraft(res.appMsgId, draftUrl, images)
      if (!coverWarning) return draft
      return draft.success
        ? { ...draft, message: coverWarning }
        : { ...draft, error: `${draft.error} ${coverWarning}` }
    }).catch((error) => this.createResult(false, {
      error: (error as Error).message,
    }))
  }

  private async fetchImageBlob(src: string): Promise<Blob> {
    const response = await fetch(src)
    if (!response.ok) throw new Error(`图片下载失败 (HTTP ${response.status})`)
    return response.blob()
  }

  protected async uploadImageByUrl(src: string): Promise<ImageUploadResult> {
    return this.uploadImageBlob(await this.fetchImageBlob(src))
  }

  private async uploadImageBlob(imageBlob: Blob): Promise<ImageUploadResult> {
    if (!this.weixinMeta) throw new Error('未登录')

    const formData = new FormData()
    const timestamp = Date.now()
    const fileName = `${timestamp}.jpg`

    formData.append('type', imageBlob.type || 'image/jpeg')
    formData.append('id', String(timestamp))
    formData.append('name', fileName)
    formData.append('lastModifiedDate', new Date().toString())
    formData.append('size', String(imageBlob.size))
    formData.append('file', imageBlob, fileName)

    const { token, userName, ticket, svrTime } = this.weixinMeta
    const seq = Date.now()

    const response = await this.runtime.fetch(
      `https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material&f=json&scene=8&writetype=doublewrite&groupid=1&ticket_id=${userName}&ticket=${ticket}&svr_time=${svrTime}&token=${token}&lang=zh_CN&seq=${seq}&t=${Math.random()}`,
      {
        method: 'POST',
        credentials: 'include',
        body: formData,
      }
    )

    const res = await response.json() as {
      cdn_url?: string
      content?: string
      base_resp?: { err_msg: string; ret: number }
    }

    if (!response.ok || res.base_resp?.err_msg !== 'ok' || !res.cdn_url) {
      throw new Error('图片上传失败')
    }

    return {
      url: res.cdn_url,
    }
  }

  private isLatexFormula(text: string): boolean {
    if (/[\\^_{}]/.test(text)) return true
    if (/[α-ωΑ-Ω]/.test(text)) return true
    if (/[∑∏∫∂∇∞≠≤≥±×÷√]/.test(text)) return true
    return false
  }

  private processLatex(content: string): string {
    const LATEX_API = 'https://latex.codecogs.com/png.latex'

    content = content.replace(/\$\$([^$]+)\$\$/g, (match, latex) => {
      if (!this.isLatexFormula(latex)) return match
      const encoded = encodeURIComponent(latex.trim())
      return `<p style="text-align: center;"><img src="${LATEX_API}?\\dpi{150}${encoded}" alt="formula" style="vertical-align: middle; max-width: 100%;"></p>`
    })

    content = content.replace(/\$([^$]+)\$/g, (match, latex) => {
      if (!this.isLatexFormula(latex)) return match
      const encoded = encodeURIComponent(latex.trim())
      return `<img src="${LATEX_API}?\\dpi{120}${encoded}" alt="formula" style="vertical-align: middle;">`
    })

    return content
  }

  private processContent(content: string): string {
    const wrapped = `<section style="margin-left: 6px; margin-right: 6px; line-height: 1.75em;">${content}</section>`
    return juice.inlineContent(wrapped, WEIXIN_CSS)
  }

  /**
   * 移除外部链接（微信不允许非 mp.weixin.qq.com 域名的链接）
   * 将 <a href="外部链接">文字</a> 转换为 文字
   */
  private stripExternalLinks(content: string): string {
    // 匹配 <a> 标签，保留微信域名的链接
    return content.replace(
      /<a\s+[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (match, href, text) => {
        // 保留微信域名的链接
        if (href && (
          href.includes('mp.weixin.qq.com') ||
          href.includes('weixin.qq.com') ||
          href.startsWith('#') ||  // 锚点链接
          href.startsWith('javascript:')  // JS 链接
        )) {
          return match
        }
        // 外部链接只保留文字
        return text
      }
    )
  }

  /**
   * 裁剪封面成公众号图文的两个真实比例(2.35:1 头图 / 1:1 转发卡片)。
   * 每种比例各有一块已锁定比例的取景框,直接按它裁;某块缺失或不合法时,
   * 退化成整图里该比例的最大居中框。
   */
  private async uploadCoverWithCrops(
    coverUri: string,
    coverCrops?: CoverCrops,
  ): Promise<{
    cdn235: string
    cdn11: string
    /** 实际用到的裁剪矩形,回填 crop_list0(公众号按它记住两个封面位的裁切) */
    rects: Array<{ ratio: string; x1: number; y1: number; x2: number; y2: number }>
  }> {
    if (!this.weixinMeta) throw new Error('未登录')
    const { token } = this.weixinMeta

    const blob = await this.fetchImageBlob(coverUri)
    const bitmap = await createImageBitmap(blob)
    const { width, height } = bitmap
    bitmap.close()
    if (!width || !height) throw new Error('封面尺寸无效')
    const aspect = width / height
    const upload = await this.uploadImageBlob(blob)

    const ratios: Array<{ crop: keyof CoverCrops; ratio: number; name: string }> = [
      { crop: 'head', ratio: 2.35, name: '2_35_1' },
      { crop: 'card', ratio: 1, name: '1_1' },
    ]
    const crops = ratios.map(({ crop, ratio }) => {
      const locked = lockCrop(coverCrops?.[crop])
      if (locked) return locked
      const w = Math.min(1, ratio / aspect)
      const h = (w * aspect) / ratio
      const x1 = (1 - w) / 2
      const y1 = (1 - h) / 2
      return { x1, y1, x2: x1 + w, y2: y1 + h }
    })

    // 2) crop_multi 一次裁出两个比例
    const formData = new FormData()
    formData.append('imgurl', upload.url)
    formData.append('size_count', String(crops.length))
    crops.forEach((crop, index) => {
      formData.append(`size${index}_x1`, crop.x1.toString())
      formData.append(`size${index}_y1`, crop.y1.toString())
      formData.append(`size${index}_x2`, crop.x2.toString())
      formData.append(`size${index}_y2`, crop.y2.toString())
    })
    formData.append('token', token)
    formData.append('lang', 'zh_CN')
    formData.append('f', 'json')
    formData.append('ajax', '1')

    const response = await this.runtime.fetch('https://mp.weixin.qq.com/cgi-bin/cropimage?action=crop_multi', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
    const res = await response.json() as {
      base_resp?: { err_msg?: string }
      result?: Array<{ cdnurl?: string; file_id?: number }>
    }
    const cdn235 = res.result?.[0]?.cdnurl
    const cdn11 = res.result?.[1]?.cdnurl
    if (!response.ok || res.base_resp?.err_msg !== 'ok' || !cdn235 || !cdn11) {
      throw new Error('公众号未返回完整的封面裁剪结果')
    }
    return {
      cdn235,
      cdn11,
      rects: ratios.map(({ name }, index) => ({ ratio: name, ...crops[index] })),
    }
  }

  private formatError(res: SaveResponse): string {
    const ret = res.ret ?? res.errcode ?? res.base_resp?.ret
    if (ret === 40164) {
      const ip = reportedIp(res.errmsg) ?? reportedIp(res.base_resp?.err_msg)
      return `本机 IP 不在公众号后台的 IP 白名单里，请到公众号后台「安全中心」把${ip ? ` ${ip} ` : '当前 IP '}加入白名单后重试`
    }

    const errorMap: Record<number, string> = {
      [-6]: '请输入验证码',
      [-8]: '请输入验证码',
      [-1]: '系统错误，请注意备份内容后重试',
      [-2]: '参数错误，请注意备份内容后重试',
      [-5]: '服务错误，请注意备份内容后重试',
      [-99]: '内容超出字数，请调整',
      [-206]: '服务负荷过大，请稍后重试',
      [200002]: '参数错误，请注意备份内容后重试',
      [200003]: '登录态超时，请重新登录',
      [412]: '图文中含非法外链',
      [62752]: '可能含有具备安全风险的链接，请检查',
      [64502]: '你输入的微信号不存在',
      [64505]: '发送预览失败，请稍后再试',
      [64506]: '保存失败，链接不合法',
      [64507]: '内容不能包含外部链接',
      [64562]: '请勿插入非微信域名的链接',
      [64509]: '正文中不能包含超过3个视频',
      [64515]: '当前素材非最新内容，请重新打开并编辑',
      [64702]: '标题超出64字长度限制',
      [64703]: '摘要超出120字长度限制',
      [64705]: '内容超出字数，请调整',
      [10806]: '正文不能有违规内容，请重新编辑',
      [10807]: '内容不能违反公众平台协议',
      [220001]: '素材管理中的存储数量已达上限',
      [220002]: '图片库已达到存储上限',
    }

    return errorMap[ret as number] || `同步失败 (错误码: ${ret})`
  }
}
