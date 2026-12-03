/**
 * 豆瓣适配器
 */
import { CodeAdapter } from '../code-adapter'
import type { Article, AuthResult, SyncResult, PlatformMeta } from '../../types'
import type { PublishOptions } from '../types'

const EDITOR_URL = 'https://www.douban.com/topic/create?subtype=note'

export class DoubanAdapter extends CodeAdapter {
  readonly meta: PlatformMeta = {
    id: 'douban',
    name: '豆瓣',
    icon: 'https://www.douban.com/favicon.ico',
    homepage: EDITOR_URL,
    capabilities: ['article'],
  }

  async checkAuth(): Promise<AuthResult> {
    try {
      const response = await this.runtime.fetch(EDITOR_URL, {
        method: 'GET',
        credentials: 'include',
      })
      if (!response.ok) return { isAuthenticated: false }
      const html = await response.text()
      const userIdMatch = html.match(/user:\s*\{\s*"id":\s*"(\d+)"/)
      const userNameMatch = html.match(/user:\s*\{[^}]*?"name":\s*"([^"]+)"/)
      const avatarMatch = html.match(/user:\s*\{[^}]*?"avatar":\s*"([^"]+)"/)
      if (!userIdMatch) return { isAuthenticated: false }

      const ck = this.runtime.getCookie
        ? await this.runtime.getCookie('.douban.com', 'ck')
        : (await this.runtime.cookies.get('.douban.com')).find(c => c.name === 'ck')?.value
      if (!ck) return { isAuthenticated: false }

      let username = userIdMatch[1]
      if (userNameMatch) {
        try {
          username = JSON.parse(`"${userNameMatch[1]}"`)
        } catch {
          username = userNameMatch[1]
        }
      }
      return {
        isAuthenticated: true,
        userId: userIdMatch[1],
        username,
        avatar: avatarMatch ? avatarMatch[1].replace(/\\\//g, '/') : '',
      }
    } catch {
      return { isAuthenticated: false }
    }
  }

  async publish(_article: Article, _options?: PublishOptions): Promise<SyncResult> {
    return this.createResult(false, { error: '豆瓣暂不支持草稿投递，请在豆瓣编辑器中手动保存。' })
  }
}
