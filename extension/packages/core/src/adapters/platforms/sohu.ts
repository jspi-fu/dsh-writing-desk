/**
 * 搜狐号适配器
 */
import { CodeAdapter, type ImageUploadResult } from '../code-adapter'
import type { Article, AuthResult, SyncResult, PlatformMeta } from '../../types'
import type { PublishOptions } from '../types'

interface SohuAccountInfo {
  id: string
  nickName: string
  avatar: string
}

type SohuReadiness =
  | { ready: true; account: SohuAccountInfo; count: number; spCm: string }
  | { ready: false; error: string }

export class SohuAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'sohu',
    name: '搜狐号',
    icon: 'https://mp.sohu.com/favicon.ico',
    homepage: 'https://mp.sohu.com/mpfe/v3/main/first/page?newsType=1',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  /** 预处理配置: 搜狐号使用 HTML 格式 */
  readonly preprocessConfig = {
    outputFormat: 'html' as const,
  }

  /** 搜狐号 API 需要的 Header 规则 */
  private readonly HEADER_RULES = [
    {
      urlFilter: '*://mp.sohu.com/*',
      headers: {
        'Origin': 'https://mp.sohu.com',
        'Referer': 'https://mp.sohu.com/',
      },
      resourceTypes: ['xmlhttprequest'],
    },
  ]

  private async readReadiness(): Promise<SohuReadiness> {
    const unreadable = { ready: false, error: '无法读取搜狐号状态，请刷新搜狐号后台或重新登录。' } as const
    try {
      const response = await this.runtime.fetch(`https://mp.sohu.com/mpbp/bp/account/list?_=${Date.now()}`, {
        method: 'GET', credentials: 'include',
      })
      if (!response.ok) return unreadable
      const res = await response.json() as {
        code: number; data?: { data?: Array<{ accounts?: SohuAccountInfo[] }> }
      }
      const accounts = res.data?.data?.flatMap(group => group.accounts ?? []) ?? []
      if (res.code !== 2000000 || !accounts[0]?.id) {
        return { ready: false, error: '未确认搜狐号账号，请刷新搜狐号后台或重新登录。' }
      }
      if (!this.runtime.getCookie) return unreadable
      const spCm = await this.runtime.getCookie('.sohu.com', 'mp-cv')
      if (!spCm?.trim()) return { ready: false, error: '搜狐号状态缺失，请刷新搜狐号后台或重新登录。' }
      return { ready: true, account: accounts[0], count: accounts.length, spCm }
    } catch {
      return unreadable
    }
  }

  async checkAuth(): Promise<AuthResult> {
    const state = await this.readReadiness()
    if (!state.ready) return { isAuthenticated: false, error: state.error }
    const { account, count } = state
    return {
      isAuthenticated: true,
      userId: String(account.id),
      username: count > 1 ? `${account.nickName} (共${count}个子账号)` : account.nickName,
      avatar: account.avatar,
    }
  }

  async publish(article: Article, options?: PublishOptions): Promise<SyncResult> {
    return this.withHeaderRules(this.HEADER_RULES, async () => {
      const state = await this.readReadiness()
      if (!state.ready) return this.createResult(false, { error: state.error })
      const accountId = String(state.account.id)
      const content = await this.processImages(
        article.html || '',
        (src) => this.uploadForAccount(src, accountId),
        {
          skipPatterns: ['sohu.com'],
          onProgress: options?.onImageProgress,
        }
      )

      // 4. 保存草稿 (v2 API - JSON 格式)
      const postData = {
        title: article.title,
        brief: '',
        content: content,
        channelId: 24,
        categoryId: -1,
        id: 0,
        userColumnId: 0,
        columnNewsIds: [],
        businessCode: 0,
        declareOriginal: false,
        cover: '',
        topicIds: [],
        isAd: 0,
        userLabels: '[]',
        reprint: false,
        customTags: '',
        infoResource: 0,
        sourceUrl: '',
        visibleToLoginedUsers: 0,
        attrIds: [],
        auto: true,
        accountId: Number(accountId),
      }

      const response = await this.runtime.fetch(
        `https://mp.sohu.com/mpbp/bp/news/v4/news/draft/v2?accountId=${encodeURIComponent(accountId)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'sp-cm': state.spCm,
          },
          body: JSON.stringify(postData),
        }
      )
      if (!response.ok) throw new Error('保存失败')
      const res = await response.json() as { success?: boolean; data?: string | number }
      if (res.success !== true || !res.data) throw new Error('保存失败')
      const postId = String(res.data)
      const draftUrl = `https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle?spm=smmp.articlelist.0.0&contentStatus=2&id=${encodeURIComponent(postId)}`
      return this.createResult(true, { postId, postUrl: draftUrl, draftOnly: true })
    }).catch(() => this.createResult(false, {
      error: '未确认搜狐号草稿保存成功，请刷新搜狐号后台或重新登录后核对草稿。',
    }))
  }

  /**
   * 通过 URL 上传图片
   */
  protected async uploadImageByUrl(src: string): Promise<ImageUploadResult> {
    const state = await this.readReadiness()
    if (!state.ready) throw new Error(state.error)
    return this.uploadForAccount(src, String(state.account.id))
  }

  private async uploadForAccount(src: string, accountId: string): Promise<ImageUploadResult> {
    try {
      const image = await fetch(src, { credentials: 'omit' })
      if (!image.ok) throw new Error()
      const formData = new FormData()
      formData.append('file', await image.blob(), 'image.jpg')
      formData.append('accountId', accountId)
      const response = await this.runtime.fetch(
        `https://mp.sohu.com/commons/front/outerUpload/image/file?accountId=${encodeURIComponent(accountId)}`,
        { method: 'POST', credentials: 'include', body: formData }
      )
      if (!response.ok) throw new Error()
      const result = await response.json() as { url?: string }
      if (!result.url) throw new Error()
      return { url: result.url }
    } catch {
      throw new Error('搜狐号图片上传失败，请在搜狐号后台核对。')
    }
  }
}
