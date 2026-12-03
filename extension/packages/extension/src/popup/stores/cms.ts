import { create } from 'zustand'
import { createLogger } from '../../lib/logger'
import { cmsAccountId, type CmsProtocol } from '../../lib/cms-id'
import { passwordKey, replaceCmsAccounts, storedCmsAccounts, withCmsAccountLock, type StoredCmsAccount } from '../../lib/cms-accounts'
import { checkAndMigrate } from '../../lib/migration'

const logger = createLogger('CMSStore')
export type CMSType = CmsProtocol
export type CMSAccount = StoredCmsAccount
type SiteInput = Pick<CMSAccount, 'type' | 'name' | 'url' | 'username'> & { password: string }
type ProbeResult = { success: boolean; error?: string }

interface CMSState {
  accounts: CMSAccount[]
  loading: boolean
  loadAccounts: () => Promise<void>
  addAccount: (account: SiteInput) => Promise<ProbeResult>
  removeAccount: (id: string) => Promise<void>
  testConnection: (id: string) => Promise<ProbeResult>
}

async function readAccounts(): Promise<CMSAccount[]> {
  return storedCmsAccounts((await chrome.storage.local.get('cmsAccounts')).cmsAccounts)
}

async function probe(site: Pick<CMSAccount, 'type' | 'url' | 'username'>, password: string): Promise<ProbeResult> {
  if (!password) return { success: false, error: '密码未找到，请重新添加账户' }
  try {
    const { type, url, username } = site
    const result = await chrome.runtime.sendMessage({ type: 'TEST_CMS_CONNECTION', payload: { type, url, username, password } })
    if (result?.success === true) return { success: true }
    return { success: false, error: result?.error || '连接失败' }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '连接失败' }
  }
}

export const useCMSStore = create<CMSState>((set) => ({
  accounts: [],
  loading: false,

  loadAccounts: async () => {
    set({ loading: true })
    try {
      set({ accounts: await readAccounts() })
    } catch {
      logger.error('Failed to load CMS accounts')
    } finally {
      set({ loading: false })
    }
  },

  addAccount: async ({ password, ...site }) => {
    try {
      const id = cmsAccountId(site)
      const duplicate = { success: false, error: '这个站点已经添加过了' }
      if ((await readAccounts()).some(a => a.id === id)) return duplicate
      const result = await probe(site, password)
      if (!result.success) return result
      return await withCmsAccountLock(async () => {
        const accounts = await readAccounts()
        if (accounts.some(a => a.id === id)) return duplicate
        const next: CMSAccount[] = [...accounts, { ...site, id, connectionStatus: 'verified', isConnected: true }]
        await chrome.storage.local.set({ cmsAccounts: next, [passwordKey(id)]: password })
        set({ accounts: next })
        return result
      })
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  },

  removeAccount: async id => {
    // A previous migration or cleanup may have failed. Don't report deletion
    // while the v1 copy still exists (or could resurrect this account).
    await checkAndMigrate()
    await withCmsAccountLock(async () => {
      const accounts = await readAccounts()
      const next = accounts.filter(a => a.id !== id)
      await replaceCmsAccounts(next, [id])
      set({ accounts: next })
    })
  },

  testConnection: async id => {
    try {
      const key = passwordKey(id)
      const storage = await chrome.storage.local.get(['cmsAccounts', key])
      const account = storedCmsAccounts(storage.cmsAccounts).find(a => a.id === id)
      if (!account) return { success: false, error: '账户不存在' }
      const result = await probe(account, storage[key])
      return await withCmsAccountLock(async () => {
        // Re-read after network I/O: a test must not resurrect a deleted account
        // or overwrite a concurrently added site or rotated password.
        const latest = await chrome.storage.local.get(['cmsAccounts', key])
        const accounts = storedCmsAccounts(latest.cmsAccounts)
        if (!accounts.some(a => a.id === id) || latest[key] !== storage[key]) return { success: false, error: '账户不存在' }
        const next = accounts.map((a): CMSAccount => {
          if (a.id !== id) return a
          const updated: CMSAccount = { ...a, isConnected: result.success, connectionStatus: result.success ? 'verified' : 'failed' }
          if (result.success) delete updated.lastError
          else updated.lastError = result.error
          return updated
        })
        await chrome.storage.local.set({ cmsAccounts: next })
        set({ accounts: next })
        return result
      })
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  },
}))
