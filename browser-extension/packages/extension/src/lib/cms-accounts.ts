import { CMS_PROTOCOLS, cmsAccountId, type CmsProtocol } from './cms-id'

export type ConnectionStatus = 'pending' | 'verified' | 'failed'
export interface StoredCmsAccount {
  id: string
  type: CmsProtocol
  name: string
  url: string
  username: string
  connectionStatus?: ConnectionStatus
  // Kept for older extension versions. Only connectionStatus authorizes a target.
  isConnected?: boolean
  lastError?: string
}

export const passwordKey = (id: string) => `cms_pwd_${id}`
export async function withCmsAccountLock<T>(run: () => Promise<T>): Promise<T> {
  return await navigator.locks.request('cms-accounts', run)
}
export const RETIRED = 'cmsRetiredPasswordIds'

export function retiredCmsIds(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(id => typeof id === 'string')) throw new Error('Invalid CMS cleanup state')
  return value
}

export function storedCmsAccounts(value: unknown): StoredCmsAccount[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(a => a && typeof a.id === 'string' && a.id &&
    CMS_PROTOCOLS.includes(a.type) && typeof a.url === 'string' && typeof a.username === 'string')) {
    throw new Error('Invalid CMS account storage')
  }
  return value
}

// Call under the account lock. Journal only IDs: a crash after switching the
// metadata must not strand a credential, or remove one still referenced by it.
export async function replaceCmsAccounts(accounts: StoredCmsAccount[], retired: string[]): Promise<void> {
  const pending = retiredCmsIds((await chrome.storage.local.get(RETIRED))[RETIRED])
  const ids = [...new Set([...pending, ...retired])]
  await chrome.storage.local.set({ cmsAccounts: accounts, ...(ids.length ? { [RETIRED]: ids } : {}) })
  const state = await chrome.storage.local.get([RETIRED, 'cmsAccounts'])
  const actual = storedCmsAccounts(state.cmsAccounts)
  if (state.cmsAccounts === undefined || actual.length !== accounts.length || accounts.some((a, i) => a.id !== actual[i].id) ||
    ids.some(id => !Array.isArray(state[RETIRED]) || !state[RETIRED].includes(id))) throw new Error('CMS account write incomplete')
  await cleanRetiredPasswords(state)
}

async function cleanRetiredPasswords(state: Record<string, unknown>): Promise<void> {
  const pending = retiredCmsIds(state[RETIRED])
  const live = new Set(storedCmsAccounts(state.cmsAccounts).map(a => a.id))
  const retired = pending.filter(id => !live.has(id)).map(passwordKey)
  if (retired.length) await chrome.storage.local.remove(retired)
}

/** Move timestamp IDs to stable IDs (ADR 0017), without dropping the only copy during a failed write. */
export function migrateCmsAccountIds(): Promise<boolean> {
  return withCmsAccountLock(async () => {
    const state = await chrome.storage.local.get(['cmsAccounts', RETIRED])
    const accounts = storedCmsAccounts(state.cmsAccounts)
    const next = new Map<string, StoredCmsAccount>()
    const moves = new Map<string, string>()
    for (const account of accounts) {
      const id = cmsAccountId(account)
      if (id !== account.id) moves.set(account.id, id)
      if (!next.has(id) || id === account.id) next.set(id, id === account.id ? account : { ...account, id })
    }
    if (!moves.size && next.size === accounts.length) {
      await cleanRetiredPasswords(state)
      return false
    }

    const keys = [...new Set([...moves.keys(), ...moves.values()])].map(passwordKey)
    const passwords = await chrome.storage.local.get(keys)
    const copies: Record<string, string> = {}
    for (const [from, to] of moves) {
      const value = passwords[passwordKey(from)]
      const target = passwordKey(to)
      if (value === undefined) continue
      const existing = copies[target] ?? passwords[target]
      if (typeof value !== 'string' || (existing !== undefined && typeof existing !== 'string')) throw new Error('Invalid saved CMS password')
      if (existing === undefined || (!existing && value)) copies[target] = value
    }
    if (Object.keys(copies).length) {
      await chrome.storage.local.set(copies)
      const saved = await chrome.storage.local.get(Object.keys(copies))
      if (Object.entries(copies).some(([key, value]) => saved[key] !== value)) throw new Error('CMS password copy incomplete')
    }
    await replaceCmsAccounts([...next.values()], [...moves.keys()])
    await chrome.storage.local.remove('platformListCache')
    return true
  })
}
